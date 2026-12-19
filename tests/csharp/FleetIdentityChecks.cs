using System;
using System.Collections.Generic;
using Sandbox.ModAPI;
using ShipOSLocalTelemetry;

class FleetIdentityChecks
{
    static void Check(bool value, string name) { if (!value) throw new Exception("Fleet identity: " + name); }
    static string Name(FakeGrid grid) { return ShipOSFleetIdentity.Read(grid, ShipOSFleetIdentity.Discover(grid)); }
    static void Add(FakeGrid grid, FakeBlock block)
    {
        block.CubeGrid = grid;
        grid.Blocks.Add(new FakeSlim { Block = block });
    }

    internal static void Run()
    {
        FakeGrid grid = new FakeGrid { EntityId = 1234567890123456789, CustomName = "Subgrid" };
        FakeRadioAntenna radio = new FakeRadioAntenna { EntityId = 50, CustomName = "[sHiPoS] Antenna", HudText = "CSFC Wayfarer" };
        Add(grid, radio);
        Check(Name(grid) == "[ShipOS] CSFC Wayfarer", "tagged radio enrolls unnamed grid using HUD text");
        Check(grid.CustomName == "Subgrid" && radio.CustomName == "[sHiPoS] Antenna" && radio.HudText == "CSFC Wayfarer", "names are never mutated");
        grid.CustomName = "Subgrid 2";
        Check(Name(grid) == "[ShipOS] CSFC Wayfarer", "resetting and numbering a subgrid does not lose enrollment");
        grid.CustomName = "[ShipOS] Sovereign";
        Check(Name(grid) == "[ShipOS] Sovereign", "meaningful tagged grid takes precedence");
        grid.CustomName = "[ShipOS] Subgrid";
        Check(Name(grid) == "[ShipOS] CSFC Wayfarer", "generic tagged grid uses antenna label");
        grid.CustomName = "[ShipOS] Subgrid Tender";
        Check(Name(grid) == "[ShipOS] Subgrid Tender", "intentional Subgrid-prefixed names preserved");
        grid.CustomName = "Subgrid";
        radio.HudText = " ";
        radio.CustomName = "Wayfarer [ShipOS]";
        Check(Name(grid) == "[ShipOS] Wayfarer", "blank HUD falls back to antenna name");
        radio.CustomName = "Radio antenna";
        radio.HudText = "[ShipOS] HUD tag only";
        Check(Name(grid) == null, "HUD text alone does not enroll a grid");
        grid.CustomName = "[ShipOS] Subgrid (#12)";
        Check(Name(grid) == "[ShipOS] HUD tag only", "already enrolled generic grid can use untagged radio HUD");
        grid.CustomName = "Subgrid";
        radio.HudText = "Other antenna";

        FakeLaserAntenna laser = new FakeLaserAntenna { EntityId = 80, CustomName = "[SHIPOS] Deep Space Relay" };
        Add(grid, laser);
        Check(Name(grid) == "[ShipOS] Deep Space Relay", "tagged laser uses custom name without a nonexistent HUD API");
        radio.CustomName = "[ShipOS] Radio";
        Check(Name(grid) == "[ShipOS] Other antenna", "useful tagged radio HUD wins over tagged laser");
        FakeRadioAntenna lowerId = new FakeRadioAntenna { EntityId = 20, CustomName = "[ShipOS] Primary", HudText = "Primary label" };
        Add(grid, lowerId);
        Check(Name(grid) == "[ShipOS] Primary label", "lowest block identity breaks otherwise equal ties");
        grid.Blocks.Reverse();
        Check(Name(grid) == "[ShipOS] Primary label", "enumeration order does not change the name");
        lowerId.Closed = true;
        radio.MarkedForClose = true;
        Check(Name(grid) == "[ShipOS] Deep Space Relay", "closed and closing antennas ignored");
        laser.CubeGrid = new FakeGrid { EntityId = 999, CustomName = "[ShipOS] Docked ship" };
        Check(Name(grid) == null, "another physical grid's antenna never enrolls this one");
        Add(grid, new FakeBlock { EntityId = 1, CustomName = "[ShipOS] Navigation LCD" });
        Check(Name(grid) == null, "ordinary block and LCD tags do not opt in");

        lowerId.Closed = false;
        lowerId.HudText = "  [SHIPOS]  Iris\n\tFlight\u0000Control  ";
        Check(Name(grid) == "[ShipOS] Iris Flight Control", "HUD whitespace and controls normalized");
        lowerId.HudText = new string('x', 2000);
        Check(Name(grid).Length == 160 && Name(grid).StartsWith("[ShipOS] "), "bounded names retain enrollment marker");
        lowerId.HudText = "";
        lowerId.CustomName = "[ShipOS]";
        Check(Name(grid) == "[ShipOS] Grid 1234567890123456789", "tag-only antenna falls back to exact 64-bit identity");
        List<IMyTerminalBlock> cached = ShipOSFleetIdentity.Discover(grid);
        lowerId.HudText = "Updated live HUD";
        grid.ThrowOnScan = true;
        Check(ShipOSFleetIdentity.Read(grid, cached) == "[ShipOS] Updated live HUD", "cached references read changed HUD without rescanning blocks");
        lowerId.CubeGrid = new FakeGrid { EntityId = 444 };
        Check(ShipOSFleetIdentity.Read(grid, cached) == null, "cached antenna moved to another grid cannot enroll the old one");
        lowerId.CubeGrid = grid;
        lowerId.CustomName = "Tag removed";
        Check(ShipOSFleetIdentity.Read(grid, cached) == null, "tag removal takes effect between discovery cycles");
        lowerId.CustomName = "[ShipOS]";
        lowerId.MarkedForClose = true;
        Check(ShipOSFleetIdentity.Read(grid, cached) == null, "cached destroyed antenna is ignored immediately");
        lowerId.MarkedForClose = false;
        grid.ThrowOnScan = true;
        Check(Name(grid) == null, "scan race does not trust partial antenna enrollment");
        grid.CustomName = "[ShipOS] Subgrid";
        Check(Name(grid) == "[ShipOS] Subgrid", "explicit grid tag survives unavailable antenna scan");
        grid.Closed = true;
        Check(Name(grid) == null && Name(null) == null, "closed and missing grids rejected");
        Console.WriteLine("Fleet identity C# 5 checks passed (radio/laser API doubles).");
    }
}

class FakeRadioAntenna : FakeBlock, IMyRadioAntenna { public string HudText { get; set; } }
class FakeLaserAntenna : FakeBlock, IMyLaserAntenna { }
