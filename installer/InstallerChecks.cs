using System;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;

// Isolated test executable only; excluded from the shipped installer.
internal static class InstallerChecks
{
    private static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static object Call(string name, params object[] args) { return typeof(Setup).GetMethod(name, BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, args); }
    private static void Set(string name, object value) { typeof(Setup).GetField(name, BindingFlags.NonPublic | BindingFlags.Static).SetValue(null, value); }
    private static string Get(string name) { return (string)typeof(Setup).GetField(name, BindingFlags.NonPublic | BindingFlags.Static).GetValue(null); }
    public static int Main()
    {
        try
        {
            foreach (string host in new string[] { "127.0.0.1", "10.1.2.3", "192.168.1.20", "172.16.0.1", "172.31.255.255" }) Check(Setup.ValidBridgeUrl("http://" + host + ":5174/api/bridge/exchange"), "Private host rejected");
            foreach (string url in new string[] { "https://shipos.echoboardhq.com/api/bridge/exchange", "http://8.8.8.8/api/bridge/exchange", "http://172.32.0.1/api/bridge/exchange", "http://localhost/api/bridge/exchange", "http://[::1]/api/bridge/exchange", "http://user:pass@192.168.1.20/api/bridge/exchange", "http://192.168.1.20/api/bridge/exchange?token=x", "http://192.168.1.20/api/bridge/exchange#x", "http://192.168.1.20/api/state" }) Check(!Setup.ValidBridgeUrl(url), "Unsafe host accepted: " + url);
            string token = "shipos_bridge_" + new string('x', 43);
            Call("ParseConnection", "node .\\runtime\\game-bridge.mjs --url \"http://192.168.1.20:5174/api/bridge/exchange\" --token \"" + token + "\"");
            Check(Get("BridgeToken") == token, "Connection token parsing");
            Check(Get("BridgeUrl") == "http://192.168.1.20:5174/api/bridge/exchange", "Connection URL parsing");
            Set("RemoteGamePc", true);
            Call("SaveConnection");
            string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ShipOS", "Data", "bridge-connection.txt");
            string original = File.ReadAllText(file);
            Check(!original.Contains(token), "Plaintext credential persisted");
            string[] lines = File.ReadAllLines(file);
            Check(Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(lines[1]), null, DataProtectionScope.CurrentUser)) == token, "DPAPI round trip");
            Call("SaveConnection");
            Check(File.ReadAllText(file) == original, "Upgrade replaced saved credentials");
            Call("ParseConnection", "incomplete command");
            Check(Get("BridgeToken") == "invalid", "Malformed command silently accepted");
            bool failed = false;
            try { Call("SaveConnection"); } catch (TargetInvocationException) { failed = true; }
            Check(failed && File.ReadAllText(file) == original, "Invalid command changed saved connection");
            Set("RemoteGamePc", false);
            Call("SaveConnection");
            Check(!File.Exists(file) && Directory.GetFiles(Path.GetDirectoryName(file), "bridge-connection.txt.previous-*").Length > 0, "Mode switch did not retain recoverable connection");
            Console.WriteLine("PASS URL restrictions, command parsing, encrypted connection, upgrade retention and invalid-input preservation");
            return 0;
        }
        catch (Exception error) { Console.Error.WriteLine(error); return 1; }
    }
}
