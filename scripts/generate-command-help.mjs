import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gameCommandHelp } from '../runtime/command-reference.mjs'

export const commandHelpFile = new URL('../public/shipos/addons/shipos-local-telemetry-mod/ShipOSLocalTelemetry/Data/Scripts/ShipOSLocalTelemetry/ShipOSCommands.cs', import.meta.url)

export function renderCommandHelp() {
  const quote = value => '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\r', '\\r').replaceAll('\n', '\\n').replaceAll('\t', '\\t') + '"'
  return `// Generated from runtime/command-reference.json by pnpm commands. Do not edit here.
using System;

namespace ShipOSLocalTelemetry
{
    internal static class ShipOSCommands
    {
        private static readonly string[] HelpLines = {
${gameCommandHelp.map(line => '            ' + quote(line) + ',').join('\n')}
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
`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const expected = renderCommandHelp()
  if (process.argv.includes('--check')) {
    if (await readFile(commandHelpFile, 'utf8') !== expected) throw Error('Command help is stale. Run pnpm commands.')
  } else await writeFile(commandHelpFile, expected)
  console.log('Command reference and game help are in sync.')
}
