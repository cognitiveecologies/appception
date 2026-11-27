import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { Library } from './Library.tsx';
import { NewApplication } from './NewApplication.tsx';
import { ApplicationView } from './ApplicationView.tsx';
import { History } from './History.tsx';
import { CVs } from './CVs.tsx';
import { ProjectPage } from './ProjectPage.tsx';

function useHash() {
  const [hash, setHash] = useState(location.hash || '#/new');
  useEffect(() => {
    const on = () => setHash(location.hash || '#/new');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const [claudeFound, setClaudeFound] = useState(true);
  useEffect(() => {
    api<{ claudeFound: boolean }>('/status').then((s) => setClaudeFound(s.claudeFound)).catch(() => {});
  }, []);

  const appMatch = hash.match(/^#\/app\/(\d+)/);
  const tab = hash.startsWith('#/library') ? 'library' : hash.startsWith('#/projects') ? 'projects' : hash.startsWith('#/cvs') ? 'cvs' : hash.startsWith('#/history') || appMatch ? 'history' : 'new';

  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="#/new">Appception</a>
        <nav>
          <a href="#/new" className={tab === 'new' ? 'on' : ''}>New application</a>
          <a href="#/library" className={tab === 'library' ? 'on' : ''}>Library</a>
          <a href="#/projects" className={tab === 'projects' ? 'on' : ''}>Projects</a>
          <a href="#/cvs" className={tab === 'cvs' ? 'on' : ''}>CVs</a>
          <a href="#/history" className={tab === 'history' ? 'on' : ''}>History</a>
        </nav>
        <a className="export" href="/api/export" download>Export backup</a>
      </header>
      {!claudeFound && (
        <div className="banner warn">
          Couldn't find the Claude Code CLI. Install it, or set <code>CLAUDE_BIN</code> to its full path and restart Appception. Generating won't work until then.
        </div>
      )}
      <main>
        {tab === 'library' && <Library />}
        {tab === 'new' && <NewApplication />}
        {tab === 'projects' && <ProjectPage />}
        {tab === 'cvs' && <CVs />}
        {hash.startsWith('#/history') && <History />}
        {appMatch && <ApplicationView id={Number(appMatch[1])} />}
      </main>
    </div>
  );
}
