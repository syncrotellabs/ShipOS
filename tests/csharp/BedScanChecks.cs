using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Sandbox.ModAPI;
using ShipOSLocalTelemetry;
using VRage.Game.ModAPI;
using VRageMath;

// Minimal read-only API doubles exercise the shipped scanner, not a reimplementation.
// These do not replace compiling the whole mod against the installed game's assemblies.
class BedScanChecks
{
    static void Check(bool value, string name) { if (!value) throw new Exception("Bed scan: " + name); }
    static JsonElement Parse(string value) { return JsonDocument.Parse(value).RootElement.Clone(); }
    static FakeSlim Bed(long id, string subtype)
    {
        return new FakeSlim {
            Definition = new FakeDefinition { Id = "MyObjectBuilder_CryoChamber/" + subtype },
            Block = new FakeBlock { EntityId = id, IsFunctional = true, CustomName = "Crew bed" },
            MaxIntegrity = 100, Integrity = 75, Position = new Vector3I { X = 1, Y = -2, Z = 3 },
            World = new Vector3D { X = 122034.125, Y = -136797.25, Z = 9.5 }
        };
    }
    internal static void Run()
    {
        FakeGrid root = new FakeGrid { EntityId = 10, CustomName = "Main ship" };
        FakeGrid wing = new FakeGrid { EntityId = 20, CustomName = "Rotor quarters" };
        FakeGrid docked = new FakeGrid { EntityId = 30, CustomName = "Docked station" };
        FakeGroups groups = new FakeGroups { Mechanical = new List<IMyCubeGrid> { wing, root }, Docked = docked };
        MyAPIGateway.GridGroups = groups;
        string[] known = { "LargeBlockBed", "LargeBlockBedFree", "LargeBlockHalfBed", "LargeBlockHalfBedOffset", "LargeBlockInsetBed", "SmallBlockBunkBed" };
        for (int index = 0; index < known.Length; index++) root.Blocks.Add(Bed(100 + index, known[index]));
        root.Blocks.Add(Bed(200, "LargeBlockCryoChamber"));
        root.Blocks.Add(Bed(201, "Bedrock"));
        root.Blocks.Add(Bed(202, "ModdedBed"));
        root.Blocks.Add(Bed(203, "LargeBlockBedDecorativeClone"));
        FakeSlim wrongType = Bed(204, "LargeBlockBed");
        wrongType.Definition.Id = "MyObjectBuilder_Cockpit/LargeBlockBed";
        root.Blocks.Add(wrongType);
        wing.Blocks.Add(Bed(300, "LargeBlockBed"));
        docked.Blocks.Add(Bed(400, "LargeBlockBed"));
        ShipOSLocalTelemetrySession scanner = new ShipOSLocalTelemetrySession();
        FakeController controller = new FakeController { CubeGrid = wing };
        string raw = scanner.BedsForTest(controller, "world-a");
        JsonElement scan = Parse(raw);
        Check(groups.LastLink == GridLinkTypeEnum.Mechanical, "mechanical group only");
        Check(scan.GetProperty("shipId").GetString() == "se-10", "deterministic mechanical anchor");
        Check(scan.GetProperty("complete").GetBoolean(), "complete scan");
        Check(scan.GetProperty("beds").GetArrayLength() == 7, "six exact definitions plus attached subgrid; no cryopods, guesses or docked beds");
        JsonElement first = scan.GetProperty("beds")[0];
        Check(first.GetProperty("id").GetString() == "se-bed-100", "stable entity ID");
        Check(first.GetProperty("gridId").GetString() == "se-10", "bed grid ID");
        Check(first.GetProperty("x").GetDouble() == 122034.125 && first.GetProperty("y").GetDouble() == -136797.25, "world coordinates");
        Check(first.GetProperty("functional").GetBoolean() && first.GetProperty("integrity").GetDouble() == 0.75, "health is distinct from electrical working state");
        int calls = groups.Calls;
        Check(scanner.BedsForTest(controller, "world-a") == raw && groups.Calls == calls, "cached packet preserves original scan time without rescanning");
        scanner.ExpireBedScanForTest();
        scanner.BedsForTest(controller, "world-a");
        Check(groups.Calls == calls + 1, "expired ten-second cache rescans");
        controller.CubeGrid = root;
        Check(Parse(scanner.BedsForTest(controller, "world-a")).GetProperty("shipId").GetString() == "se-10", "cockpit change preserves construct identity");
        calls = groups.Calls;
        scanner.BedsForTest(controller, "world-b");
        Check(groups.Calls == calls + 1, "world change invalidates cache");
        Check(scanner.BedsForTest(null, "world-b") == "", "on foot omits scan");
        calls = groups.Calls;
        scanner.BedsForTest(controller, "world-b");
        Check(groups.Calls == calls + 1, "returning aboard forces scan");

        root.Blocks.Clear(); wing.Blocks.Clear();
        FakeSlim unfinished = Bed(0, "LargeBlockBed"); unfinished.Block = null;
        root.Blocks.Add(unfinished);
        FakeSlim unhealthy = Bed(500, "LargeBlockBed"); unhealthy.Integrity = -50; unhealthy.Block.IsFunctional = false;
        root.Blocks.Add(unhealthy);
        root.CustomName = "A\u0001\n\"B";
        scan = Parse(scanner.BedsForTest(controller, "health"));
        Check(scan.GetProperty("beds")[0].GetProperty("id").GetString() == "se-bed-cell-10:1:-2:3", "unfinished block cell fallback");
        Check(!scan.GetProperty("beds")[0].GetProperty("functional").GetBoolean(), "unfinished bed not functional");
        Check(scan.GetProperty("beds")[1].GetProperty("integrity").GetDouble() == 0, "integrity bounded");
        Check(!scan.GetProperty("shipName").GetString().Contains("\u0001"), "labels sanitize controls and remain valid JSON");

        root.Blocks.Clear();
        for (int index = 0; index < 513; index++) root.Blocks.Add(Bed(1000 + index, "LargeBlockBed"));
        scan = Parse(scanner.BedsForTest(controller, "bed-cap"));
        Check(!scan.GetProperty("complete").GetBoolean() && scan.GetProperty("beds").GetArrayLength() == 512, "bed cap is explicit partial scan");
        root.Blocks.Clear();
        FakeSlim irrelevant = Bed(0, "LargeBlockCryoChamber");
        for (int index = 0; index < 100001; index++) root.Blocks.Add(irrelevant);
        scan = Parse(scanner.BedsForTest(controller, "block-cap"));
        Check(!scan.GetProperty("complete").GetBoolean(), "block inspection cap is explicit partial scan");
        root.Blocks.Clear();
        List<IMyCubeGrid> originalGroup = groups.Mechanical;
        groups.Mechanical = new List<IMyCubeGrid> { root };
        for (int index = 0; index < 128; index++) groups.Mechanical.Add(new FakeGrid { EntityId = 100 + index, CustomName = "Subgrid" });
        scan = Parse(scanner.BedsForTest(controller, "grid-cap"));
        Check(!scan.GetProperty("complete").GetBoolean(), "grid cap is explicit partial scan");
        groups.Mechanical = originalGroup;
        FakeSlim invalidPosition = Bed(9000, "LargeBlockBed"); invalidPosition.World.X = double.NaN;
        root.Blocks.Add(invalidPosition);
        scan = Parse(scanner.BedsForTest(controller, "invalid-position"));
        Check(!scan.GetProperty("complete").GetBoolean() && scan.GetProperty("beds").GetArrayLength() == 0, "bad coordinates mark partial without invalid JSON");
        root.ThrowOnScan = true;
        scan = Parse(scanner.BedsForTest(controller, "failed-grid"));
        Check(!scan.GetProperty("complete").GetBoolean(), "grid failure is not authoritative empty manifest");
        root.ThrowOnScan = false;
        MyAPIGateway.GridGroups = null;
        scan = Parse(scanner.BedsForTest(controller, "missing-groups"));
        Check(!scan.GetProperty("complete").GetBoolean(), "missing mechanical API is partial");
        root.Closed = true;
        Check(scanner.BedsForTest(controller, "closed-grid") == "", "closed ship omits scan");
        Console.WriteLine("Bed scanner C# 5 checks passed (API doubles; full game assembly check still required).");
    }
}

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        private string _worldId;
        public void ExpireBedScanForTest() { _nextBedScanAt = DateTime.MinValue; }
        public string BedsForTest(IMyShipController controller, string world)
        {
            _worldId = world;
            StringBuilder text = new StringBuilder();
            AppendBedTelemetry(text, controller);
            return text.Length == 0 ? "" : text.ToString().Substring(",\"bedScan\":".Length);
        }
        private static string BlockName(IMyCubeBlock block) { return block.CustomName; }
        private static void AppendString(StringBuilder builder, string name, string value, bool comma)
        { if (comma) builder.Append(','); builder.Append('"').Append(name).Append("\":").Append(JsonSerializer.Serialize(value)); }
        private static void AppendNumber(StringBuilder builder, string name, double value, bool comma)
        { if (comma) builder.Append(','); builder.Append('"').Append(name).Append("\":").Append(value.ToString("0.###", CultureInfo.InvariantCulture)); }
    }
}

namespace VRageMath
{
    public struct Vector3I { public int X, Y, Z; }
    public struct Vector3D { public double X, Y, Z; }
}
namespace VRage.Game.ModAPI
{
    public enum GridLinkTypeEnum { Mechanical, Physical }
    public interface IMyCubeBlock { long EntityId { get; } bool Closed { get; } bool MarkedForClose { get; } bool IsFunctional { get; } string CustomName { get; } }
    public interface IMyCubeGrid
    {
        long EntityId { get; } string CustomName { get; } bool Closed { get; } bool MarkedForClose { get; }
        void GetBlocks(List<IMySlimBlock> blocks, Func<IMySlimBlock, bool> collect);
    }
    public interface IMySlimBlock
    {
        bool IsFullyDismounted { get; } FakeDefinition BlockDefinition { get; } IMyCubeBlock FatBlock { get; }
        Vector3I Position { get; } float Integrity { get; } float MaxIntegrity { get; }
        void ComputeWorldCenter(out Vector3D value);
    }
    public interface IMyGridGroups { void GetGroup(IMyCubeGrid node, GridLinkTypeEnum type, ICollection<IMyCubeGrid> collection); }
    public class FakeDefinition { public string Id; }
}
namespace Sandbox.ModAPI
{
    public interface IMyTerminalBlock : IMyCubeBlock { IMyCubeGrid CubeGrid { get; } }
    public interface IMyRadioAntenna : IMyTerminalBlock { string HudText { get; } }
    public interface IMyLaserAntenna : IMyTerminalBlock { }
    public interface IMyShipController { IMyCubeGrid CubeGrid { get; } }
    public static class MyAPIGateway { public static IMyGridGroups GridGroups; }
}
class FakeController : IMyShipController { public IMyCubeGrid CubeGrid { get; set; } }
class FakeBlock : IMyTerminalBlock
{
    public long EntityId { get; set; } public bool Closed { get; set; } public bool MarkedForClose { get; set; }
    public bool IsFunctional { get; set; } public string CustomName { get; set; }
    public IMyCubeGrid CubeGrid { get; set; }
}
class FakeSlim : IMySlimBlock
{
    public bool IsFullyDismounted { get; set; }
    public FakeDefinition Definition; public FakeDefinition BlockDefinition { get { return Definition; } }
    public FakeBlock Block; public IMyCubeBlock FatBlock { get { return Block; } }
    public Vector3I Position { get; set; } public float Integrity { get; set; } public float MaxIntegrity { get; set; }
    public Vector3D World;
    public void ComputeWorldCenter(out Vector3D value) { value = World; }
}
class FakeGrid : IMyCubeGrid
{
    public long EntityId { get; set; } public string CustomName { get; set; }
    public bool Closed { get; set; } public bool MarkedForClose { get; set; }
    public bool ThrowOnScan;
    public readonly List<IMySlimBlock> Blocks = new List<IMySlimBlock>();
    public void GetBlocks(List<IMySlimBlock> blocks, Func<IMySlimBlock, bool> collect)
    {
        if (ThrowOnScan) throw new Exception("Grid closed during enumeration");
        foreach (IMySlimBlock block in Blocks) if (collect(block) && blocks != null) blocks.Add(block);
    }
}
class FakeGroups : IMyGridGroups
{
    public List<IMyCubeGrid> Mechanical; public IMyCubeGrid Docked; public GridLinkTypeEnum LastLink; public int Calls;
    public void GetGroup(IMyCubeGrid node, GridLinkTypeEnum type, ICollection<IMyCubeGrid> collection)
    {
        Calls++; LastLink = type;
        foreach (IMyCubeGrid grid in Mechanical) collection.Add(grid);
        if (type != GridLinkTypeEnum.Mechanical) collection.Add(Docked);
    }
}
