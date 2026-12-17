using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace ShipOSLocalTelemetry
{
    // Display-only protocol. No entity lookup, autopilot, terminal actions or AI execution.
    internal sealed class ShipOSNavigation
    {
        internal bool Active, Synced;
        internal string Name;
        internal double X, Y, Z, Speed;
        internal DateTime Expires;

        internal static ShipOSNavigation Parse(string source, string world, string session, DateTime now)
        {
            try
            {
                if (string.IsNullOrEmpty(source) || source.Length > 4096) return null;
                var fields = new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (string raw in source.Split('\n'))
                {
                    string line = raw.TrimEnd('\r');
                    if (line.Length == 0) continue;
                    int split = line.IndexOf('=');
                    if (split <= 0 || fields.Count >= 16) return null;
                    fields.Add(line.Substring(0, split), line.Substring(split + 1));
                }
                if (fields["version"] != "1" || fields["world"] != world || fields["session"] != session) return null;
                Guid revision;
                if (!Guid.TryParse(fields["revision"], out revision)) return null;
                DateTime expires;
                if (!DateTime.TryParse(fields["expires"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out expires)) return null;
                expires = expires.ToUniversalTime();
                if (expires <= now || expires > now.AddSeconds(30)) return null;
                if ((fields["active"] != "0" && fields["active"] != "1") || (fields["synced"] != "0" && fields["synced"] != "1")) return null;
                string name = Encoding.UTF8.GetString(Convert.FromBase64String(fields["name"]));
                if (name.Length > 120 || (fields["active"] == "1" && name.Length == 0)) return null;
                foreach (char character in name) if (char.IsControl(character)) return null;
                double x, y, z, speed;
                if (!Number(fields["x"], out x) || !Number(fields["y"], out y) || !Number(fields["z"], out z)
                    || !Number(fields["speed"], out speed) || speed < 1 || speed > 10000) return null;
                return new ShipOSNavigation { Active = fields["active"] == "1", Synced = fields["synced"] == "1", Name = name, X = x, Y = y, Z = z, Speed = speed, Expires = expires };
            }
            catch { return null; }
        }

        private static bool Number(string value, out double result)
        {
            return double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out result)
                && !double.IsNaN(result) && !double.IsInfinity(result) && Math.Abs(result) <= 1e12;
        }

        internal string Render(double x, double y, double z, DateTime now)
        {
            double distance = Math.Sqrt((X - x) * (X - x) + (Y - y) * (Y - y) + (Z - z) * (Z - z));
            long seconds = (long)Math.Ceiling(distance / Speed);
            string eta = (seconds / 3600).ToString(CultureInfo.InvariantCulture) + "h " + ((seconds / 60) % 60).ToString("00") + "m " + (seconds % 60).ToString("00") + "s";
            return "[SHIPOS]\nNAVIGATION" + ((!Synced || Expires <= now) ? " - LAST KNOWN / LINK STALE" : "")
                + "\nDEST: " + Name
                + "\n\nFLIGHT PATH (XYZ m)\n" + Coordinates(x, y, z) + "\n  -> " + Coordinates(X, Y, Z)
                + "\n\nDISTANCE: " + (distance / 1000).ToString("0.00", CultureInfo.InvariantCulture) + " km"
                + "\nCRUISE ETA: " + eta + "\nAT: " + Speed.ToString("0.##", CultureInfo.InvariantCulture) + " m/s"
                + "\nStraight line; no braking / obstacles.\nDisplay only - not autopilot.";
        }

        private static string Coordinates(double x, double y, double z)
        {
            return x.ToString("0.00", CultureInfo.InvariantCulture) + " : " + y.ToString("0.00", CultureInfo.InvariantCulture) + " : " + z.ToString("0.00", CultureInfo.InvariantCulture);
        }
    }
}
