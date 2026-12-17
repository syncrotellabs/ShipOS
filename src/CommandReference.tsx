import reference from '../runtime/command-reference.json'

export function CommandReference() {
  return <details className="betaCommandReference">
    <summary>Commands & shortcuts <small>Game chat · LCDs · keyboard</small></summary>
    <p>In Space Engineers, type <code>/shipos help</code> for the chat command list. This reference grows as ShipOS gains commands.</p>
    {reference.groups.map(group => <section key={group.id} aria-labelledby={`shipos-commands-${group.id}`}>
      <h3 id={`shipos-commands-${group.id}`}>{group.title}</h3>
      <p>{group.note}</p>
      <dl>{group.commands.map(entry => <div key={entry.command}>
        <dt>{group.id === 'keyboard' ? <kbd>{entry.command}</kbd> : <code>{entry.command}</code>}
          {entry.aliases.length > 0 && <span className="betaCommandAliases">Also: {entry.aliases.map(alias => <code key={alias}>{alias}</code>)}</span>}
        </dt>
        <dd><p>{entry.description}</p><small>{entry.requires}</small></dd>
      </div>)}</dl>
    </section>)}
  </details>
}
