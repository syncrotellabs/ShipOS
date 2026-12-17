import { portraitDossiersCore } from './portraitDossiersCore.ts'
import { portraitDossiersCivilian } from './portraitDossiersCivilian.ts'
import { portraitDossiersFrontier } from './portraitDossiersFrontier.ts'

export type PortraitDossier = {
  portraitId: string
  name: string
  title: string
  origin: string
  backstory: string
  serviceRecord: string
  disciplinaryRecord: string
  custodyRecord: string
  motivation: string
  qualifications: readonly string[]
}

/** Authored fictional starting material, never an assessment of real people. */
export const portraitDossiers: readonly PortraitDossier[] = [
  ...portraitDossiersCore,
  ...portraitDossiersCivilian,
  ...portraitDossiersFrontier,
]

export function portraitDossierBiography(dossier: PortraitDossier): string {
  const fields: [string, string][] = [
    ['Title', dossier.title],
    ['Background', dossier.backstory],
    ['Origin', dossier.origin],
    ['Service record', dossier.serviceRecord],
    ['Disciplinary record', dossier.disciplinaryRecord],
    ['Custody / prison record', dossier.custodyRecord],
    ['Current aims', dossier.motivation],
  ]
  if (fields.some(([, value]) => typeof value !== 'string' || !value.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))) throw Error(`Incomplete fictional portrait dossier: ${dossier.portraitId}`)
  const biography = [
    ...fields.map(([label, value]) => `${label}: ${value.trim()}`),
    'Fictional Covenant NPC dossier. Authored story material, not verified credentials, a background check, or a trustworthiness score.',
  ].join('\n\n')
  if (biography.length >= 4000 || new TextEncoder().encode(biography).byteLength >= 4000) throw Error(`Fictional portrait dossier exceeds the biography limit: ${dossier.portraitId}`)
  return biography
}
