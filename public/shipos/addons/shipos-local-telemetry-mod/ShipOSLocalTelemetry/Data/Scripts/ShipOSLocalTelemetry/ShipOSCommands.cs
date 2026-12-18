// Generated from runtime/command-reference.json by pnpm commands. Do not edit here.
using System;

namespace ShipOSLocalTelemetry
{
    internal static class ShipOSCommands
    {
        private static readonly string[] HelpLines = {
            "ShipOS commands:",
            "/shipos help - Show this list; no AI needed.",
            "/shipos status - Ask AI for a telemetry report.",
            "/shipos hail <grid-id> <message> - Ship-context AI: hail se-123 mission status.",
            "/shipos nav - Show destination and cruise ETA; no AI.",
            "/shipos <message> - Talk to AI; @ShipOS <message> also works.",
            "/shipos crew - Crew approval guidance.",
            "/shipos crew approve - Approve pending NPC spawn (AiEnabled).",
            "/shipos crew cancel - Cancel pending NPC spawn.",
            "/shipos credits - Credit approval guidance.",
            "/shipos credits approve - Approve pending game + ledger credits.",
            "/shipos credits cancel - Cancel pending credit request.",
            "LCD: [SHIPOS] + navigation (or location). Reference: Configuration > Commands & shortcuts.",
        };

        internal static bool TryHelp(string request, out string[] lines)
        {
            string text = (request ?? string.Empty).Trim();
            bool help = text.Length == 0 || text.Equals("help", StringComparison.OrdinalIgnoreCase)
                || (text.Length > 4 && text.Substring(0, 4).Equals("help", StringComparison.OrdinalIgnoreCase) && char.IsWhiteSpace(text[4]));
            lines = help ? HelpLines : null;
            return help;
        }
    }
}
