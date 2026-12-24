// Top fans, overall or in this run of the match. The fan's own row is marked, and shown below if they are not in the top list.
export function Leaderboard({ board, error }) {
  if (!board) return <p className="quiet-text">{error || 'Loading the leaderboard…'}</p>;
  if (board.leaders.length === 0) {
    return (
      <div className="empty">
        <p><strong>The board is empty.</strong></p>
        <p className="quiet-text">{board.scope === 'match' ? 'A new match has just started. Pick a range for the next over to lead it.' : 'Pick a range for the next over to be the first on it.'}</p>
      </div>
    );
  }
  const meShown = board.leaders.some((row) => row.you);
  return (
    <>
      <table className="leaders">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col" className="name">Fan</th>
            <th scope="col"><abbr title="Exact ranges">Exact</abbr></th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {/* Names and ranks can repeat, and rows hold no state, so the position is the key. */}
          {board.leaders.map((row, index) => <Row key={index} row={row} />)}
          {board.me && !meShown && <Row row={board.me} gap />}
        </tbody>
      </table>
      {error && <p className="error">{error}</p>}
    </>
  );
}

function Row({ row, gap = false }) {
  const classes = [row.you && 'you', gap && 'gap', row.rank === 1 && 'first'].filter(Boolean).join(' ');
  return (
    <tr className={classes || undefined}>
      <td>{row.rank}</td>
      <th scope="row" className="name">{row.name}{row.you && <span className="you-tag"> (you)</span>}</th>
      <td>{row.exact}</td>
      <td className="pts">{row.points}</td>
    </tr>
  );
}
