import { howOut, oversText } from '@krikbuzz/engine';
import { useState } from 'react';

export function Scorecard({ score }) {
  const [picked, setPicked] = useState(null); // null follows the innings being played
  const index = picked ?? score.innings.length - 1;
  const innings = score.innings[index] ?? score.innings.at(-1);
  const isCurrent = index === score.innings.length - 1 && !score.result;
  const economy = (b) => (b.balls === 0 ? '0.00' : ((b.runs / b.balls) * 6).toFixed(2));

  return (
    <>
      {score.innings.length > 1 && (
        <div className="switch" role="group" aria-label="Innings">
          {score.innings.map((item, i) => (
            <button key={item.battingTeam} aria-pressed={i === index} onClick={() => setPicked(i)}>
              {item.battingTeam} {item.runs}/{item.wickets}
            </button>
          ))}
        </div>
      )}
      <p className="card-total">
        <strong>{innings.battingTeam}</strong> {innings.runs}/{innings.wickets} ({oversText(innings.legalBalls)} overs)
      </p>

      <div className="scroll">
        <table>
          <thead>
            <tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr>
          </thead>
          <tbody>
            {Object.entries(innings.batters).map(([name, batter]) => {
              const batting = isCurrent && !batter.out;
              return (
                <tr key={name} className={batting ? 'batting-now' : undefined}>
                  <th scope="row">
                    {name}
                    <small>{batting ? 'batting' : howOut(batter.out)}</small>
                  </th>
                  <td><strong>{batter.runs}</strong></td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="quiet-text">Extras {innings.extras}</p>

      {Object.keys(innings.bowlers).length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr>
            </thead>
            <tbody>
              {Object.entries(innings.bowlers).map(([name, bowler]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{oversText(bowler.balls)}</td><td>{bowler.runs}</td><td><strong>{bowler.wickets}</strong></td><td>{economy(bowler)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
