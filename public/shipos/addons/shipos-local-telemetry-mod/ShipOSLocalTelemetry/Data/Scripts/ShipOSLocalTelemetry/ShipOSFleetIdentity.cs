using Sandbox.ModAPI;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using VRage.Game.ModAPI;

namespace ShipOSLocalTelemetry
{
    // Read-only naming policy. This never renames a grid or changes an antenna's broadcast state.
    internal static class ShipOSFleetIdentity
    {
        internal const string Tag = "[ShipOS]";
        private const int MaxNameLength = 160;

        internal static List<IMyTerminalBlock> Discover(IMyCubeGrid grid)
        {
            List<IMyTerminalBlock> antennas = new List<IMyTerminalBlock>();
            if (grid == null || grid.Closed || grid.MarkedForClose) return antennas;
            try
            {
                // Grid-local enumeration only: never scan a terminal-system/mechanical group.
                List<IMySlimBlock> blocks = new List<IMySlimBlock>();
                grid.GetBlocks(blocks, slim => slim != null
                    && (slim.FatBlock is IMyRadioAntenna || slim.FatBlock is IMyLaserAntenna));
                foreach (IMySlimBlock slim in blocks)
                {
                    IMyTerminalBlock block = slim.FatBlock as IMyTerminalBlock;
                    if (block != null && block.CubeGrid != null && block.CubeGrid.EntityId == grid.EntityId) antennas.Add(block);
                }
            }
            catch { antennas.Clear(); }
            return antennas;
        }

        internal static string Read(IMyCubeGrid grid, List<IMyTerminalBlock> antennas)
        {
            if (grid == null || grid.Closed || grid.MarkedForClose) return null;
            string gridName = Clean(grid.CustomName);
            bool gridTagged = HasTag(grid.CustomName);
            bool genericGrid = IsGenericGridName(gridName);
            // An intentional tagged grid name always wins over block labels.
            if (gridTagged && !genericGrid) return TaggedName(gridName);

            IMyTerminalBlock selected = null;
            string selectedLabel = null;
            bool selectedTagged = false;
            bool selectedHasHud = false;
            try
            {
                // References are refreshed on discovery; names and grid membership are checked every packet.
                foreach (IMyTerminalBlock block in antennas ?? new List<IMyTerminalBlock>())
                {
                    if (block == null || block.Closed || block.MarkedForClose
                        || block.CubeGrid == null || block.CubeGrid.EntityId != grid.EntityId) continue;
                    bool tagged = HasTag(block.CustomName);
                    if (!gridTagged && !tagged) continue;
                    // Laser antennas do not expose HudText in the ModAPI. Their block name is the label.
                    IMyRadioAntenna radio = block as IMyRadioAntenna;
                    string hud = radio == null ? string.Empty : Clean(radio.HudText);
                    bool hasHud = WithoutTag(hud).Length > 0;
                    string label = hasHud ? hud : Clean(block.CustomName);
                    if (selected != null && (selectedTagged && !tagged
                        || selectedTagged == tagged && selectedHasHud && !hasHud
                        || selectedTagged == tagged && selectedHasHud == hasHud && selected.EntityId <= block.EntityId)) continue;
                    selected = block;
                    selectedLabel = label;
                    selectedTagged = tagged;
                    selectedHasHud = hasHud;
                }
            }
            catch
            {
                // Split/unload races must not enroll a partially inspected, untagged grid.
                return gridTagged ? TaggedName(gridName) : null;
            }

            if (selected == null) return gridTagged ? TaggedName(gridName) : null;
            if (WithoutTag(selectedLabel).Length == 0)
                selectedLabel = genericGrid ? "Grid " + grid.EntityId.ToString(CultureInfo.InvariantCulture) : gridName;
            return TaggedName(selectedLabel);
        }

        private static bool HasTag(string value)
        {
            return value != null && value.IndexOf(Tag, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static string WithoutTag(string value)
        {
            string result = value ?? string.Empty;
            int index;
            while ((index = result.IndexOf(Tag, StringComparison.OrdinalIgnoreCase)) >= 0)
                result = result.Remove(index, Tag.Length);
            return result.Trim();
        }

        private static bool IsGenericGridName(string value)
        {
            string name = WithoutTag(value);
            if (name.Length == 0 || name.Equals("Subgrid", StringComparison.OrdinalIgnoreCase)) return true;
            if (!name.StartsWith("Subgrid", StringComparison.OrdinalIgnoreCase)) return false;
            // Recognize automatic numbered variants, but preserve intentional names such as Subgrid Tender.
            foreach (char character in name.Substring(7))
                if (!char.IsDigit(character) && !char.IsWhiteSpace(character) && "-_:()#".IndexOf(character) < 0) return false;
            return true;
        }

        private static string TaggedName(string value)
        {
            // Keep the existing wire contract: every fleet display name visibly carries the enrollment tag.
            string label = WithoutTag(Clean(value));
            if (label.Length == 0) label = "Subgrid";
            if (label.Length > MaxNameLength - Tag.Length - 1) label = label.Substring(0, MaxNameLength - Tag.Length - 1).TrimEnd();
            return Tag + " " + label;
        }

        private static string Clean(string value)
        {
            StringBuilder result = new StringBuilder();
            foreach (char character in value ?? string.Empty)
            {
                bool space = char.IsControl(character) || char.IsWhiteSpace(character);
                if (space && (result.Length == 0 || result[result.Length - 1] == ' ')) continue;
                result.Append(space ? ' ' : character);
                if (result.Length >= 512) break;
            }
            return result.ToString().Trim();
        }
    }
}
