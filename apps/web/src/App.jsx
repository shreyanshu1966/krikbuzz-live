import Logo from './Logo.jsx';

export function App() {
  return (
    <>
      <header className="top">
        <div className="wrap">
          <h1><a className="home" href="/"><Logo /></a></h1>
        </div>
      </header>
      <main className="wrap">
        <p className="notice">The live match centre is on its way.</p>
      </main>
      <footer className="wrap">A demo match with invented players. Every ball is simulated.</footer>
    </>
  );
}
