import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { checkServerHealth } from './lib/storage';

export default function App() {
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void checkServerHealth().then((online) => {
      if (active) {
        setServerOnline(online);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-white">
                SFU Grade Tracker
              </span>
              <span className="ml-2 rounded-md bg-rose-600/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                4.33
              </span>
            </div>
          </div>
          <span className="text-xs text-slate-400">
            {serverOnline === true
              ? 'Server Online'
              : serverOnline === false
                ? 'Local Mode Ready'
                : 'Checking server...'}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center">
          <h1 className="text-xl font-bold text-white">
            SFU Grade Tracker &amp; Friend Compare
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Core UI shell ready. Full navigation and friend comparison views are
            wired in Task 5.
          </p>
        </div>
      </main>
    </div>
  );
}
