using System;
using System.Collections.Generic;
using System.Text;
using System.Text.Json;
using Sandbox.ModAPI;
using ShipOSLocalTelemetry;

class DamageChecks
{
    static void Check(bool value, string name) { if (!value) throw new Exception("Damage report: " + name); }
    internal static void Run()
    {
        List<IMyTerminalBlock> blocks = new List<IMyTerminalBlock> {
            new FakeBlock { EntityId = 1000000000000000001, CustomName = "Port \"Reactor\"", IsFunctional = false },
            new FakeBlock { EntityId = 2, CustomName = "Working battery", IsFunctional = true },
            new FakeBlock { EntityId = 3, CustomName = "Airlock\nDoor\u0000", IsFunctional = false },
            new FakeBlock { EntityId = 4, CustomName = " ", IsFunctional = false }
        };
        JsonElement report = JsonDocument.Parse(ShipOSLocalTelemetrySession.DamageForTest(blocks)).RootElement;
        Check(report.GetProperty("nonFunctionalBlockCount").GetInt32() == 3, "functional blocks excluded");
        JsonElement names = report.GetProperty("nonFunctionalBlocks");
        Check(names[0].GetProperty("name").GetString() == "Airlock Door", "control characters cleaned");
        Check(names[1].GetProperty("name").GetString() == "Unnamed block", "empty label fallback");
        Check(names[2].GetProperty("id").GetString() == "se-block-1000000000000000001", "64-bit ID remains text and order is deterministic");
        Check(names[2].GetProperty("name").GetString() == "Port \"Reactor\"", "custom names preserved");
        blocks.Clear();
        for (int index = 70; index > 0; index--) blocks.Add(new FakeBlock { EntityId = index, CustomName = new string('x', 200), IsFunctional = false });
        report = JsonDocument.Parse(ShipOSLocalTelemetrySession.DamageForTest(blocks)).RootElement;
        Check(report.GetProperty("nonFunctionalBlockCount").GetInt32() == 70, "full count retained above cap");
        names = report.GetProperty("nonFunctionalBlocks");
        Check(names.GetArrayLength() == 64 && names[0].GetProperty("id").GetString() == "se-block-1", "bounded, sorted names");
        Check(names[0].GetProperty("name").GetString().Length == 160, "bounded labels");
        blocks.Clear();
        report = JsonDocument.Parse(ShipOSLocalTelemetrySession.DamageForTest(blocks)).RootElement;
        Check(report.GetProperty("nonFunctionalBlockCount").GetInt32() == 0 && report.GetProperty("nonFunctionalBlocks").GetArrayLength() == 0, "repaired grid emits explicit empty list");
        Console.WriteLine("Damage report C# 5 checks passed (API doubles).");
    }
}

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        public static string DamageForTest(List<IMyTerminalBlock> blocks)
        {
            StringBuilder packet = new StringBuilder("{\"test\":true");
            AppendBlockDamage(packet, blocks);
            return packet.Append('}').ToString();
        }
    }
}
