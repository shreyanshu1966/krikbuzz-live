const KINDS = { W: 'wicket', 6: 'six', 4: 'four' };

// The coloured circle for one delivery. The text always says what happened too.
export function Ball({ symbol }) {
  return <span className={`ball ${KINDS[symbol] ?? ''}`}>{symbol}</span>;
}
