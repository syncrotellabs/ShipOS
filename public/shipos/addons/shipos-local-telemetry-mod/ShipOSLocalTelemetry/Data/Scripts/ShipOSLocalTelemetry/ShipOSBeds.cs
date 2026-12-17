using Sandbox.ModAPI;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using VRage.Game.ModAPI;
using VRageMath;

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        private const int MaxBedScanBeds = 512;
        private const int MaxBedScanGrids = 128;
        private const int MaxBedScanBlocks = 100000;
        private readonly List<IMyCubeGrid> _bedScanGrids = new List<IMyCubeGrid>();
        private long _bedScanControlledGridId;
        private string _bedScanWorldId;
        private string _cachedBedScanJson;
        private DateTime _nextBedScanAt = DateTime.MinValue;

        // Exact game definition IDs, not CustomName, translations, or substring guesses.
        // MDK's generated definition listing / ModAPI reference:
        // https://github.com/malware-dev/MDK-SE/wiki/Type-Definition-Listing
        // https://malforge.github.io/spaceengineers/modapi/Sandbox.ModAPI.Ingame.IMyCryoChamber.html
        // Unknown modded variants intentionally await an explicit definition mapping.
        private static readonly HashSet<string> BedDefinitions = new HashSet<string>(StringComparer.Ordinal)
        {
            "MyObjectBuilder_CryoChamber/LargeBlockBed",
            "MyObjectBuilder_CryoChamber/LargeBlockBedFree",
            "MyObjectBuilder_CryoChamber/LargeBlockHalfBed",
            "MyObjectBuilder_CryoChamber/LargeBlockHalfBedOffset",
            "MyObjectBuilder_CryoChamber/LargeBlockInsetBed",
            "MyObjectBuilder_CryoChamber/SmallBlockBunkBed"
        };

        private void ResetBedScan()
        {
            _bedScanControlledGridId = 0;
            _bedScanWorldId = null;
            _cachedBedScanJson = null;
            _nextBedScanAt = DateTime.MinValue;
            _bedScanGrids.Clear();
        }

        private void AppendBedTelemetry(StringBuilder packet, IMyShipController controller)
        {
            IMyCubeGrid controlledGrid;
            try { controlledGrid = controller == null ? null : controller.CubeGrid; }
            catch { ResetBedScan(); return; }
            if (controlledGrid == null || controlledGrid.Closed || controlledGrid.MarkedForClose || string.IsNullOrEmpty(_worldId))
            {
                ResetBedScan();
                return;
            }

            DateTime now = DateTime.UtcNow;
            if (_bedScanControlledGridId != controlledGrid.EntityId || _bedScanWorldId != _worldId)
            {
                ResetBedScan();
                _bedScanControlledGridId = controlledGrid.EntityId;
                _bedScanWorldId = _worldId;
            }
            if (_cachedBedScanJson == null || now >= _nextBedScanAt)
            {
                try { _cachedBedScanJson = ScanBeds(controlledGrid, now); }
                catch
                {
                    // Group topology can change mid-scan. Never interrupt other telemetry,
                    // and never describe a failed scan as an authoritative empty manifest.
                    StringBuilder failed = new StringBuilder(256);
                    failed.Append("{\"version\":1");
                    AppendString(failed, "shipId", "se-" + _bedScanControlledGridId.ToString(CultureInfo.InvariantCulture), true);
                    AppendString(failed, "shipName", "Ship", true);
                    AppendString(failed, "scannedAt", now.ToString("o", CultureInfo.InvariantCulture), true);
                    failed.Append(",\"complete\":false,\"beds\":[]}");
                    _cachedBedScanJson = failed.ToString();
                }
                _nextBedScanAt = now.AddSeconds(10);
            }
            packet.Append(",\"bedScan\":").Append(_cachedBedScanJson);
        }

        private string ScanBeds(IMyCubeGrid controlledGrid, DateTime scannedAt)
        {
            bool complete = true;
            _bedScanGrids.Clear();
            try
            {
                // Mechanical includes rotors/pistons/hinges, NOT connector- or gear-docked ships.
                if (MyAPIGateway.GridGroups == null) complete = false;
                else MyAPIGateway.GridGroups.GetGroup(controlledGrid, GridLinkTypeEnum.Mechanical, _bedScanGrids);
            }
            catch { complete = false; }
            if (!_bedScanGrids.Contains(controlledGrid)) { complete = false; _bedScanGrids.Add(controlledGrid); }
            _bedScanGrids.RemoveAll(grid =>
            {
                bool invalid = grid == null || grid.Closed || grid.MarkedForClose;
                if (invalid) complete = false;
                return invalid;
            });
            _bedScanGrids.Sort((left, right) => left.EntityId.CompareTo(right.EntityId));
            // A stable mechanical-group anchor prevents cockpit changes creating new ships.
            IMyCubeGrid anchor = _bedScanGrids.Count == 0 ? controlledGrid : _bedScanGrids[0];
            if (_bedScanGrids.Count > MaxBedScanGrids) complete = false;
            int inspected = 0;
            int written = 0;
            StringBuilder beds = new StringBuilder(4096);
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);

            for (int index = 0; index < _bedScanGrids.Count && index < MaxBedScanGrids; index++)
            {
                IMyCubeGrid grid = _bedScanGrids[index];
                if (inspected >= MaxBedScanBlocks) { complete = false; break; }
                try
                {
                    // The API visits every block, but we allocate no all-block list and bound
                    // definition/property work and serialized output independently.
                    grid.GetBlocks(null, slim =>
                    {
                        if (inspected >= MaxBedScanBlocks) { complete = false; return false; }
                        inspected++;
                        try
                        {
                            if (slim == null || slim.IsFullyDismounted || slim.BlockDefinition == null) return false;
                            string definitionId = slim.BlockDefinition.Id.ToString();
                            if (!BedDefinitions.Contains(definitionId)) return false;
                            if (written >= MaxBedScanBeds) { complete = false; return false; }
                            IMyCubeBlock block = slim.FatBlock;
                            if (block != null && (block.Closed || block.MarkedForClose)) { complete = false; return false; }
                            string id = BedIdentity(grid.EntityId, block == null ? 0 : block.EntityId, slim.Position);
                            if (!seen.Add(id)) return false;
                            Vector3D position;
                            slim.ComputeWorldCenter(out position);
                            if (!ValidBedCoordinate(position.X) || !ValidBedCoordinate(position.Y) || !ValidBedCoordinate(position.Z))
                            { complete = false; return false; }
                            double integrity = slim.MaxIntegrity > 0 ? slim.Integrity / slim.MaxIntegrity : 0;
                            if (double.IsNaN(integrity) || double.IsInfinity(integrity)) { complete = false; return false; }
                            string name = block == null ? "Bed" : BlockName(block);
                            // Build each record separately so an API failure cannot leave invalid JSON.
                            StringBuilder bed = new StringBuilder(512);
                            bed.Append('{');
                            AppendString(bed, "id", id, false);
                            AppendString(bed, "gridId", "se-" + grid.EntityId.ToString(CultureInfo.InvariantCulture), true);
                            AppendString(bed, "gridName", BedLabel(grid.CustomName, "Grid"), true);
                            AppendString(bed, "name", BedLabel(name, "Bed"), true);
                            AppendString(bed, "definitionId", definitionId, true);
                            AppendNumber(bed, "x", position.X, true);
                            AppendNumber(bed, "y", position.Y, true);
                            AppendNumber(bed, "z", position.Z, true);
                            bed.Append(",\"functional\":").Append(block != null && block.IsFunctional ? "true" : "false");
                            AppendNumber(bed, "integrity", Math.Max(0, Math.Min(1, integrity)), true);
                            bed.Append('}');
                            if (written > 0) beds.Append(',');
                            beds.Append(bed);
                            written++;
                        }
                        catch { complete = false; }
                        return false;
                    });
                }
                catch { complete = false; }
            }
            StringBuilder result = new StringBuilder(beds.Length + 256);
            result.Append('{');
            AppendNumber(result, "version", 1, false);
            AppendString(result, "shipId", "se-" + anchor.EntityId.ToString(CultureInfo.InvariantCulture), true);
            AppendString(result, "shipName", BedLabel(anchor.CustomName, "Ship"), true);
            AppendString(result, "scannedAt", scannedAt.ToString("o", CultureInfo.InvariantCulture), true);
            result.Append(",\"complete\":").Append(complete ? "true" : "false");
            result.Append(",\"beds\":[").Append(beds).Append("]}");
            return result.ToString();
        }

        private static string BedIdentity(long gridId, long blockId, Vector3I position)
        {
            if (blockId != 0) return "se-bed-" + blockId.ToString(CultureInfo.InvariantCulture);
            return "se-bed-cell-" + gridId.ToString(CultureInfo.InvariantCulture) + ":"
                + position.X.ToString(CultureInfo.InvariantCulture) + ":"
                + position.Y.ToString(CultureInfo.InvariantCulture) + ":"
                + position.Z.ToString(CultureInfo.InvariantCulture);
        }

        private static bool ValidBedCoordinate(double value)
        {
            return !double.IsNaN(value) && !double.IsInfinity(value) && Math.Abs(value) <= 1e12;
        }

        private static string BedLabel(string value, string fallback)
        {
            if (string.IsNullOrWhiteSpace(value)) return fallback;
            StringBuilder text = new StringBuilder(120);
            foreach (char character in value)
            {
                if (text.Length >= 120) break;
                text.Append(char.IsControl(character) ? ' ' : character);
            }
            string label = text.ToString().Trim();
            return label.Length == 0 ? fallback : label;
        }
    }
}
