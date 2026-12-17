import reference from './command-reference.json' with { type: 'json' }

export const gameCommandHelp = [
  reference.helpHeader,
  ...reference.groups.find(group => group.id === 'chat').commands.map(entry => `${entry.command} - ${entry.help}`),
  reference.helpFooter,
]

export const isHelpRequest = message => /^help(?:\s|$)/i.test(message.trim())
