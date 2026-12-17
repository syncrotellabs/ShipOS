using Sandbox.ModAPI;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        // Same terminal-block scope and IsFunctional trigger as the existing alarm.
        // Power loss / switched-off blocks are not classified as structural damage.
        private static void AppendBlockDamage(StringBuilder packet, List<IMyTerminalBlock> blocks)
        {
            List<IMyTerminalBlock> damaged = blocks.FindAll(block => !block.IsFunctional);
            damaged.Sort((left, right) => left.EntityId.CompareTo(right.EntityId));
            AppendNumber(packet, "nonFunctionalBlockCount", damaged.Count, true);
            packet.Append(",\"nonFunctionalBlocks\":[");
            for (int index = 0; index < Math.Min(64, damaged.Count); index++)
            {
                IMyTerminalBlock block = damaged[index];
                if (index > 0) packet.Append(',');
                packet.Append('{');
                AppendString(packet, "id", "se-block-" + block.EntityId.ToString(CultureInfo.InvariantCulture), false);
                AppendString(packet, "name", DamageBlockLabel(BlockName(block)), true);
                packet.Append('}');
            }
            packet.Append(']');
        }

        private static string DamageBlockLabel(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "Unnamed block";
            StringBuilder label = new StringBuilder(160);
            foreach (char character in name)
            {
                if (label.Length >= 160) break;
                label.Append(char.IsControl(character) ? ' ' : character);
            }
            string value = label.ToString().Trim();
            return value.Length == 0 ? "Unnamed block" : value;
        }
    }
}
