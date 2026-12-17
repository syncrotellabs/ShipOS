import { useEffect, useState } from 'react'

export const modVersion = '2026.12.17.4'
export const appVersion = '0.2.0-beta.12'
export const modDownload = `/shipos/addons/ShipOSLocalTelemetry-${modVersion}.zip`
export const installerDownload = `/shipos/downloads/ShipOS-${appVersion}-Setup.exe`
let installerAvailable: Promise<boolean> | undefined

export function InstallerDownload() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    installerAvailable ??= fetch('/shipos/downloads/RELEASE-MANIFEST.json', { cache: 'no-store' }).then(async response => {
      if (!response.ok) return false
      const manifest = await response.json()
      return manifest.available === true && manifest.version === appVersion && manifest.artifacts?.some((item: { file: string }) => item.file === `ShipOS-${appVersion}-Setup.exe`)
    }).catch(() => false)
    void installerAvailable.then(setAvailable)
  }, [])
  return available ? <a className="betaModDownload" href={installerDownload} download>Download Windows installer ↓</a> : null
}

export function ModDownloads() {
  return <section className="betaSettingsSection" id="mod-downloads">
    <h3>Gaming PC downloads</h3>
    <p>Telemetry mod <strong>{modVersion}</strong> · ShipOS <strong>v{appVersion}</strong></p>
    <div className="betaActions"><InstallerDownload /><a href="/shipos/downloads/SHA256SUMS.txt" download>Installer checksum</a></div>
    <p><strong>Recommended: Windows installer.</strong> One package installs the app, bundled runtime, mod and background helper. For your two-computer setup, select “Gaming PC: connect to ShipOS running on my other computer” and paste the connection command once. Future updates remember it. Close the game before installing and reload your world afterward.</p>
    <p className="betaMuted">Windows 10/11 x64 with .NET Framework 4.8. Unsigned beta: Windows may show a publisher warning. AiEnabled and Ollama remain separate installs; no firewall changes or automatic game approvals.</p>
    <h4>Advanced: individual ZIP downloads</h4>
    <div className="betaActions">
      <a href={modDownload} download>Download telemetry mod ZIP</a>
      <a href={`/shipos/addons/ShipOS-game-collector-${appVersion}.zip`} download>Download gaming-PC collector ZIP</a>
      <a href="/shipos/addons/SHA256SUMS.txt" download>SHA-256 checksums</a>
    </div>
    <ol>
      <li>Save and exit your Space Engineers world, then extract the mod ZIP on the gaming PC.</li>
      <li>Run <code>install-shipos-local-telemetry-mod.cmd</code>. Enable <strong>ShipOSLocalTelemetry</strong> in the save’s Mods list if it is not already enabled, then reload the world.</li>
      <li>For a separate gaming PC, stop the old collector, extract the collector ZIP and run your existing connection command from that folder. Keep the same bridge key. Node.js 24 is required; no dependency install is needed.</li>
    </ol>
    <p className="betaMuted">Crew and credit actions also require the local ShipOS app v{appVersion}. The website receives telemetry only; request game actions in the local app and approve them in game. AiEnabled spawning and credit changes still need live-game validation.</p>
  </section>
}
