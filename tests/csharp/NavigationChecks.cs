using System;
using System.Text;
using ShipOSLocalTelemetry;

class NavigationChecks
{
    static void Check(bool value, string name) { if (!value) throw new Exception(name); }
    static void Main()
    {
        BedScanChecks.Run();
        DamageChecks.Run();
        FleetIdentityChecks.Run();
        DateTime now = DateTime.UtcNow;
        string source = "version=1\nworld=test-world\nsession=test-session\nrevision=" + Guid.NewGuid().ToString()
            + "\nexpires=" + now.AddSeconds(15).ToString("o") + "\nactive=1\nsynced=1\nname="
            + Convert.ToBase64String(Encoding.UTF8.GetBytes("Earth")) + "\nx=10000\ny=0\nz=0\nspeed=100\n";
        ShipOSNavigation value = ShipOSNavigation.Parse(source, "test-world", "test-session", now);
        Check(value != null && value.Active && value.Synced, "valid display");
        string rendered = value.Render(0, 0, 0, now);
        Check(rendered.Contains("DEST: Earth") && rendered.Contains("10.00 km") && rendered.Contains("0h 01m 40s"), "distance and ETA");
        Check(value.Render(0.125, -0.125, 0, now).Contains("0.13 : -0.13 : 0.00"), "hundredth coordinates");
        Check(value.Render(0, 0, 0, now.AddSeconds(16)).Contains("LINK STALE"), "expired display is labeled");
        Check(ShipOSNavigation.Parse(source, "wrong-world", "test-session", now) == null, "world binding");
        Check(ShipOSNavigation.Parse(source, "test-world", "wrong-session", now) == null, "session binding");
        Check(ShipOSNavigation.Parse(source, "test-world", "test-session", now.AddSeconds(16)) == null, "stale input rejected");
        Check(ShipOSNavigation.Parse(source, "test-world", "test-session", now.AddSeconds(-31)) == null, "far future rejected");
        foreach (string broken in new string[] { source + "world=test-world\n", source.Replace("x=10000", "x=NaN"), source.Replace("speed=100", "speed=0"), source.Replace("active=1", "active=2"), new string('x', 4097), source.Replace("name=RWFydGg=", "name=QQpC") })
            Check(ShipOSNavigation.Parse(broken, "test-world", "test-session", now) == null, "malformed envelope rejected");
        Check(!ShipOSNavigation.Parse(source.Replace("active=1", "active=0"), "test-world", "test-session", now).Active, "clear accepted");
        Check(ShipOSNavigation.Parse(source.Replace("synced=1", "synced=0"), "test-world", "test-session", now).Render(0,0,0,now).Contains("LINK STALE"), "relay disconnect labeled");
        Console.WriteLine("Navigation C# 5 parser/display checks passed.");
    }
}
