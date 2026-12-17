using Sandbox.Game.Entities;
using Sandbox.ModAPI;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using VRage;
using VRage.Game;
using VRage.Game.ModAPI;
using VRageMath;

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        // Thin optional adapter to the author's public delegate API, not an AiEnabled dependency.
        // Contract: https://github.com/jturp/AiEnabled/blob/main/API/RemoteBotAPI.cs
        private const long CrewApiChannel = 2408831996;
        private const string CrewCommandFile = "ShipOSLocalTelemetry.crew-command.txt";
        private const string CrewResultFile = "ShipOSLocalTelemetry.crew-result.txt";
        private Func<bool> _crewCanSpawn;
        private Func<string, string, MyPositionAndOrientation, MyCubeGrid, string, long?, Color?, Action<IMyCharacter, long>, long> _crewSpawn;
        private Func<long, long, bool> _crewFollow;
        private Dictionary<string, string> _pendingCrew;
        private string _handledCrewId = string.Empty;
        private bool _crewApiSubscribed;
        private Dictionary<string, string> _creditCheck;
        private long _creditOwner;
        private DateTime _creditDeadline;

        private bool CreditsReady()
        {
            long balance;
            return MyAPIGateway.Session != null && MyAPIGateway.Session.Player != null && MyAPIGateway.Multiplayer != null && MyAPIGateway.Multiplayer.IsServer && !MyAPIGateway.Multiplayer.MultiplayerActive && MyAPIGateway.Session.Player.TryGetBalanceInfo(out balance);
        }

        public override void LoadData()
        {
            MyAPIGateway.Utilities.RegisterMessageHandler(CrewApiChannel, ReceiveCrewApi);
            _crewApiSubscribed = true;
        }

        private void ReceiveCrewApi(object payload)
        {
            var methods = payload as Dictionary<string, Delegate>;
            if (methods == null) return;
            Delegate method;
            if (methods.TryGetValue("CanSpawn", out method)) _crewCanSpawn = method as Func<bool>;
            if (methods.TryGetValue("SpawnBotQueuedWithId", out method)) _crewSpawn = method as Func<string, string, MyPositionAndOrientation, MyCubeGrid, string, long?, Color?, Action<IMyCharacter, long>, long>;
            if (methods.TryGetValue("FollowPlayer", out method)) _crewFollow = method as Func<long, long, bool>;
        }

        private void CloseCrewApi()
        {
            if (_crewApiSubscribed && MyAPIGateway.Utilities != null) MyAPIGateway.Utilities.UnregisterMessageHandler(CrewApiChannel, ReceiveCrewApi);
            _crewApiSubscribed = false;
            _crewSpawn = null;
            _crewCanSpawn = null;
            _crewFollow = null;
        }

        private bool CrewReady(out string reason)
        {
            reason = "AiEnabled ready for an approved local crew spawn.";
            if (MyAPIGateway.Session == null || MyAPIGateway.Session.Player == null || MyAPIGateway.Multiplayer == null || !MyAPIGateway.Multiplayer.IsServer || MyAPIGateway.Multiplayer.MultiplayerActive)
            { reason = "Crew spawning is supported in local single-player worlds only."; return false; }
            if (_crewSpawn == null || _crewCanSpawn == null)
            { reason = "AiEnabled API not detected. Enable AiEnabled and its required dependencies, then reload the world."; return false; }
            try { if (_crewCanSpawn()) return true; }
            catch { }
            reason = "AiEnabled is not ready to spawn (initializing or helper limit reached).";
            return false;
        }

        private void AppendCrewSupport(StringBuilder packet)
        {
            string reason;
            bool ready = CrewReady(out reason);
            packet.Append(",\"crewSupport\":{\"protocol\":1,\"ready\":").Append(ready ? "true" : "false");
            packet.Append(",\"creditsReady\":").Append(CreditsReady() ? "true" : "false");
            AppendString(packet, "reason", reason, true);
            packet.Append('}');
        }

        private static bool CrewIdentity(string value)
        {
            if (value == null || value.Length < 8 || value.Length > 100) return false;
            foreach (char ch in value) if (!(ch >= 'a' && ch <= 'z') && !(ch >= 'A' && ch <= 'Z') && !(ch >= '0' && ch <= '9') && ch != '-' && ch != '_') return false;
            return true;
        }

        private static Dictionary<string, string> ReadCrewEnvelope(TextReader reader)
        {
            // Read at most 4097 characters, including malformed input without line breaks.
            char[] buffer = new char[4097];
            int length = reader.ReadBlock(buffer, 0, buffer.Length);
            if (length > 4096) throw new Exception("Crew envelope is too large.");
            var result = new Dictionary<string, string>();
            foreach (string line in new string(buffer, 0, length).Split('\n'))
            {
                int index = line.IndexOf('=');
                if (index > 0) result[line.Substring(0, index)] = line.Substring(index + 1).TrimEnd('\r');
            }
            return result;
        }

        private static void WriteCrewEnvelope(TextWriter writer, Dictionary<string, string> fields)
        {
            foreach (var field in fields) writer.WriteLine(field.Key + "=" + field.Value);
        }

        private void ReadCrewCommand()
        {
            if (MyAPIGateway.Utilities == null || MyAPIGateway.Session == null) return;
            try
            {
                CheckCreditResult();
                if (_pendingCrew != null && DateTime.Parse(_pendingCrew["expires"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUniversalTime() < DateTime.UtcNow)
                { CompleteCrew(_pendingCrew, "failed", "Approval expired; no NPC was created."); _pendingCrew = null; }
                if (!MyAPIGateway.Utilities.FileExistsInGlobalStorage(CrewCommandFile)) return;
                Dictionary<string, string> command;
                using (var reader = MyAPIGateway.Utilities.ReadFileInGlobalStorage(CrewCommandFile)) command = ReadCrewEnvelope(reader);
                foreach (string key in new[] { "version", "id", "crewId", "session", "world", "expires" }) if (!command.ContainsKey(key)) return;
                if (command["version"] != "1" || !CrewIdentity(command["id"]) || !CrewIdentity(command["crewId"]) || command["session"] != _sessionId) return;
                if (_worldId == null) _worldId = ReadOrCreateWorldIdentity();
                if (command["world"] != _worldId || command["id"] == _handledCrewId || (_pendingCrew != null && command["id"] == _pendingCrew["id"])) return;
                DateTime expires;
                if (!DateTime.TryParse(command["expires"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out expires) || expires.ToUniversalTime() < DateTime.UtcNow || expires.ToUniversalTime() > DateTime.UtcNow.AddMinutes(3)) return;
                if (_pendingCrew != null) return;
                if (command.ContainsKey("kind") && command["kind"] == "credits") { ReadCreditCommand(command); return; }
                if (command.ContainsKey("kind") && command["kind"] != "crew") return;
                foreach (string key in new[] { "name", "role", "model", "color" }) if (!command.ContainsKey(key)) return;
                string name = Encoding.UTF8.GetString(Convert.FromBase64String(command["name"]));
                if (string.IsNullOrWhiteSpace(name) || name.Length > 80) return;
                foreach (char ch in name) if (char.IsControl(ch)) return;
                if (command["role"] != "CREW" && command["role"] != "REPAIR" && command["role"] != "COMBAT" && command["role"] != "SCAVENGER") return;
                if (command["model"] != "Default_Astronaut" && command["model"] != "Default_Astronaut_Female") return;
                uint rgb;
                if (command["color"].Length != 7 || command["color"][0] != '#' || !uint.TryParse(command["color"].Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out rgb)) return;
                // A per-world, per-contact receipt survives helper restarts and replayed commands.
                string ledger = CrewLedgerName(command);
                if (MyAPIGateway.Utilities.FileExistsInWorldStorage(ledger, typeof(ShipOSLocalTelemetrySession)))
                {
                    Dictionary<string, string> saved;
                    using (var reader = MyAPIGateway.Utilities.ReadFileInWorldStorage(ledger, typeof(ShipOSLocalTelemetrySession))) saved = ReadCrewEnvelope(reader);
                    if (saved["status"] != "failed" || saved["id"] == command["id"])
                    {
                        CompleteCrew(command, saved["status"], saved["status"] == "confirmed" ? "This contact was already spawned. No duplicate was created." : "A previous request exists. Check the NPC in game before taking further action.", saved.ContainsKey("entityId") ? saved["entityId"] : "");
                        return;
                    }
                }
                string reason;
                if (!CrewReady(out reason)) { CompleteCrew(command, "failed", reason); return; }
                _pendingCrew = command;
                MyAPIGateway.Utilities.ShowMessage("ShipOS", "Deploy " + name + " (" + command["role"] + ")? Stand on foot in a safe clear area on a stationary ship or ground. Type /shipos crew approve within two minutes, or /shipos crew cancel.");
            }
            catch { /* Partial file writes are retried; no game action occurs here. */ }
        }

        private static string CrewLedgerName(Dictionary<string, string> command) { return "ShipOS.crew-" + (command.ContainsKey("kind") && command["kind"] == "credits" ? command["id"] : command["crewId"]) + ".txt"; }

        private void CompleteCrew(Dictionary<string, string> command, string status, string message, string entityId = "")
        {
            var result = new Dictionary<string, string> { { "version", "1" }, { "id", command["id"] }, { "session", command["session"] }, { "world", command["world"] }, { "status", status }, { "entityId", entityId }, { "message", EncodeChatValue(message) } };
            if (command.ContainsKey("balanceBefore")) result["balanceBefore"] = command["balanceBefore"];
            if (command.ContainsKey("balanceAfter")) result["balanceAfter"] = command["balanceAfter"];
            // Persist before reporting or calling the spawning API. Unknown outcomes must not retry.
            using (var writer = MyAPIGateway.Utilities.WriteFileInWorldStorage(CrewLedgerName(command), typeof(ShipOSLocalTelemetrySession))) WriteCrewEnvelope(writer, result);
            using (var writer = MyAPIGateway.Utilities.WriteFileInGlobalStorage(CrewResultFile)) WriteCrewEnvelope(writer, result);
            _handledCrewId = command["id"];
            MyAPIGateway.Utilities.ShowMessage("ShipOS", message);
        }

        private bool HandleCrewChat(ulong sender, string request)
        {
            if (request.Equals("credits", StringComparison.OrdinalIgnoreCase) || request.StartsWith("credits ", StringComparison.OrdinalIgnoreCase)) return HandleCreditChat(sender, request);
            if (!request.Equals("crew", StringComparison.OrdinalIgnoreCase) && !request.StartsWith("crew ", StringComparison.OrdinalIgnoreCase)) return false;
            if (MyAPIGateway.Session == null || MyAPIGateway.Session.Player == null || sender != MyAPIGateway.Session.Player.SteamUserId) return true;
            if (_pendingCrew == null) { MyAPIGateway.Utilities.ShowMessage("ShipOS", "No pending crew request. Hire a contact and request deployment in Mission control."); return true; }
            if (_pendingCrew.ContainsKey("kind") && _pendingCrew["kind"] == "credits") { MyAPIGateway.Utilities.ShowMessage("ShipOS", "This is a credit request. Use /shipos credits approve or /shipos credits cancel."); return true; }
            if (request.Equals("crew cancel", StringComparison.OrdinalIgnoreCase))
            { CompleteCrew(_pendingCrew, "failed", "Cancelled in game. No NPC was created."); _pendingCrew = null; return true; }
            if (!request.Equals("crew approve", StringComparison.OrdinalIgnoreCase))
            { MyAPIGateway.Utilities.ShowMessage("ShipOS", "Use /shipos crew approve or /shipos crew cancel."); return true; }
            var command = _pendingCrew;
            string reason;
            if (!CrewReady(out reason) || DateTime.Parse(command["expires"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUniversalTime() < DateTime.UtcNow)
            { CompleteCrew(command, "failed", "Not ready or request expired. Request deployment again when ready."); _pendingCrew = null; return true; }
            var character = GetControlledEntity() as IMyCharacter;
            if (character == null || character != MyAPIGateway.Session.Player.Character || character.Physics == null || character.Physics.LinearVelocity.Length() > 1)
            { MyAPIGateway.Utilities.ShowMessage("ShipOS", "Exit the cockpit and stand still on foot on stationary ground or a stationary ship, then approve again."); return true; }
            Vector3D target = character.GetPosition() + character.WorldMatrix.Forward * 2.5 + character.WorldMatrix.Up;
            Vector3D? free = MyEntities.FindFreePlace(target, 0.8f, 10, 5, 0.5f);
            if (!free.HasValue || Vector3D.DistanceSquared(free.Value, target) > 9)
            { MyAPIGateway.Utilities.ShowMessage("ShipOS", "No clear nearby spawn position. Move to a larger safe area and approve again."); return true; }
            IHitInfo floor;
            if (!MyAPIGateway.Physics.CastRay(free.Value, free.Value - character.WorldMatrix.Up * 3, out floor) || floor == null || floor.HitEntity == character)
            { MyAPIGateway.Utilities.ShowMessage("ShipOS", "No supporting surface detected. Stand on a ship deck or ground and approve again."); return true; }
            var grid = floor.HitEntity as MyCubeGrid;
            if (grid != null && grid.Physics != null && grid.Physics.LinearVelocity.Length() > 1)
            { MyAPIGateway.Utilities.ShowMessage("ShipOS", "Stop the ship before deploying crew."); return true; }
            _pendingCrew = null;
            bool submitted = false;
            try
            {
                CompleteCrew(command, "unconfirmed", "Approved and queued in AiEnabled. Waiting for the actual NPC result; do not request a duplicate.");
                uint rgb = uint.Parse(command["color"].Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                Color color = new Color((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb);
                long owner = MyAPIGateway.Session.Player.IdentityId;
                string name = Encoding.UTF8.GetString(Convert.FromBase64String(command["name"]));
                submitted = true;
                long spawnId = _crewSpawn(command["model"], name, new MyPositionAndOrientation(free.Value, character.WorldMatrix.Forward, character.WorldMatrix.Up), grid, command["role"], owner, color, (bot, id) => {
                    if (bot == null) { CompleteCrew(command, "failed", "AiEnabled did not create an NPC. Check its helper limits and retry."); return; }
                    bool following = false;
                    try { if (command["role"] == "CREW" && _crewFollow != null) following = _crewFollow(bot.EntityId, owner); } catch { }
                    CompleteCrew(command, "confirmed", name + " spawned as " + command["role"] + (following ? " and is following you." : ". Use AiEnabled's interaction menu to assign tasks or follow orders."), bot.EntityId.ToString(CultureInfo.InvariantCulture));
                });
                if (spawnId < 0) CompleteCrew(command, "failed", "AiEnabled rejected the spawn request; no NPC was created.");
            }
            catch
            {
                try { CompleteCrew(command, submitted ? "unconfirmed" : "failed", submitted ? "Spawn result uncertain. Check in game; automatic retry is blocked." : "Could not save the deployment receipt. No NPC was requested."); } catch { }
            }
            return true;
        }

        private void ReadCreditCommand(Dictionary<string, string> command)
        {
            long amount;
            if (!command.ContainsKey("amount") || !long.TryParse(command["amount"], out amount) || amount < 1 || amount > 1000000000 || _creditCheck != null) return;
            string ledger = CrewLedgerName(command);
            if (MyAPIGateway.Utilities.FileExistsInWorldStorage(ledger, typeof(ShipOSLocalTelemetrySession)))
            {
                Dictionary<string, string> saved;
                using (var reader = MyAPIGateway.Utilities.ReadFileInWorldStorage(ledger, typeof(ShipOSLocalTelemetrySession))) saved = ReadCrewEnvelope(reader);
                // Replay the receipt only; never repeat RequestChangeBalance for an existing request.
                using (var writer = MyAPIGateway.Utilities.WriteFileInGlobalStorage(CrewResultFile)) WriteCrewEnvelope(writer, saved);
                _handledCrewId = command["id"];
                return;
            }
            if (!CreditsReady()) { CompleteCrew(command, "failed", "No local single-player bank account is available. No credits were added."); return; }
            _pendingCrew = command;
            MyAPIGateway.Utilities.ShowMessage("ShipOS", "Cheat: add " + amount.ToString("N0") + " Space Engineers credits, then record the same amount in ShipOS? Type /shipos credits approve within two minutes, or /shipos credits cancel.");
        }

        private bool HandleCreditChat(ulong sender, string request)
        {
            if (MyAPIGateway.Session == null || MyAPIGateway.Session.Player == null || sender != MyAPIGateway.Session.Player.SteamUserId) return true;
            if (_pendingCrew == null || !_pendingCrew.ContainsKey("kind") || _pendingCrew["kind"] != "credits") { MyAPIGateway.Utilities.ShowMessage("ShipOS", "No pending credit request. Open Configuration > Sandbox cheats."); return true; }
            if (request.Equals("credits cancel", StringComparison.OrdinalIgnoreCase)) { CompleteCrew(_pendingCrew, "failed", "Credit request cancelled; neither balance was changed."); _pendingCrew = null; return true; }
            if (!request.Equals("credits approve", StringComparison.OrdinalIgnoreCase)) { MyAPIGateway.Utilities.ShowMessage("ShipOS", "Use /shipos credits approve or /shipos credits cancel."); return true; }
            var command = _pendingCrew;
            _pendingCrew = null;
            if (!CreditsReady() || DateTime.Parse(command["expires"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUniversalTime() < DateTime.UtcNow) { CompleteCrew(command, "failed", "Credit request expired or game bank unavailable. No credits were added."); return true; }
            long before, amount = long.Parse(command["amount"], CultureInfo.InvariantCulture);
            if (!MyAPIGateway.Session.Player.TryGetBalanceInfo(out before) || before < 0 || before > long.MaxValue - amount) { CompleteCrew(command, "failed", "Could not read a valid balance or amount would overflow. No credits were added."); return true; }
            command["balanceBefore"] = before.ToString(CultureInfo.InvariantCulture);
            bool submitted = false;
            try
            {
                CompleteCrew(command, "unconfirmed", "Credit change approved; waiting for the game balance to confirm. Do not repeat this request.");
                _creditOwner = MyAPIGateway.Session.Player.IdentityId;
                _creditCheck = command;
                _creditDeadline = DateTime.UtcNow.AddSeconds(20);
                submitted = true;
                MyAPIGateway.Session.Player.RequestChangeBalance(amount);
            }
            catch
            {
                _creditCheck = null;
                try { CompleteCrew(command, submitted ? "unconfirmed" : "failed", submitted ? "Credit result uncertain. Check the game balance; automatic retry is blocked." : "Could not persist the receipt. No credits were requested."); } catch { }
            }
            return true;
        }

        private void CheckCreditResult()
        {
            if (_creditCheck == null) return;
            long balance;
            var command = _creditCheck;
            long expected = long.Parse(command["balanceBefore"], CultureInfo.InvariantCulture) + long.Parse(command["amount"], CultureInfo.InvariantCulture);
            if (CreditsReady() && MyAPIGateway.Session.Player.IdentityId == _creditOwner && MyAPIGateway.Session.Player.TryGetBalanceInfo(out balance) && balance == expected)
            {
                command["balanceAfter"] = balance.ToString(CultureInfo.InvariantCulture);
                CompleteCrew(command, "confirmed", "Game confirmed +" + command["amount"] + " credits. Current game balance: " + balance.ToString("N0") + ". ShipOS will record the same credit increase.");
                _creditCheck = null;
            }
            else if (DateTime.UtcNow > _creditDeadline)
            {
                CompleteCrew(command, "unconfirmed", "The expected credit balance was not confirmed. Check the game account. ShipOS has not credited its ledger, and automatic retry is blocked.");
                _creditCheck = null;
            }
        }
    }
}
