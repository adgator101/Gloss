import { useState } from 'react';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import { Header, type InfoPage } from './components/Header';
import { Hero } from './components/Hero';
import { Book, Remember } from './components/Study';
import { Install, InstallActions, type Browser } from './components/Install';
import { Dialog, Info } from './components/Info';
import { FloatingCard } from './components/FloatingCard';
import { Subtitles } from './components/Subtitles';
import { repo } from './data/content';

export default function App() {
  const [browser, install] = useState<Browser | null>(null);
  const [page, info] = useState<InfoPage | null>(null);
  const [word, lookup] = useState<string | null>(null);
  const [selected, select] = useState('opportunity');
  const [saved, setSaved] = useState<string[]>([]);
  const toggle = (key: string) =>
    setSaved((list) => (list.includes(key) ? list.filter((id) => id !== key) : [key, ...list]));
  const getGloss = () => install(/Firefox/.test(navigator.userAgent) ? 'Firefox' : 'Chrome');
  return (
    <>
      <Header count={saved.length} install={getGloss} info={info} />
      <main>
        <Hero lookup={lookup} install={install} saved={saved} toggle={toggle} />
        <Subtitles saved={saved} toggle={toggle} select={select} />
        <Remember selected={selected} saved={saved} openBook={() => info('wordbook')} />
        <section className="finish wrap" id="install">
          <img src="/favicon.svg" alt="" width="78" height="78" />
          <h2>Start with your next word.</h2>
          <p>
            Your wordbook stays in your browser unless you choose to sync with Google Drive. No
            account required.
          </p>
          <InstallActions install={install} />
          <button className="text-link" onClick={() => info('privacy')}>
            <LockKeyhole size={16} /> How Gloss handles your data
          </button>
        </section>
      </main>
      <footer className="wrap">
        <a href="#top" className="brand">
          <img src="/favicon.svg" alt="" width="30" height="30" /> Gloss
        </a>
        <button onClick={() => info('faq')}>FAQ</button>
        <button onClick={() => info('privacy')}>Privacy</button>
        <button onClick={() => info('credits')}>API credits</button>
        <a href={repo}>
          GitHub <ArrowUpRight size={15} />
        </a>
      </footer>
      {browser && <Install browser={browser} select={install} close={() => install(null)} />}
      {page && (
        <Info page={page} close={() => info(null)} credits={() => info('credits')}>
          <Book saved={saved} toggle={toggle} lookup={lookup} />
        </Info>
      )}
      {word && (
        <Dialog label="Sample lookup" close={() => lookup(null)}>
          <FloatingCard wordKey={word} saved={saved} toggle={toggle} close={() => lookup(null)} />
        </Dialog>
      )}
    </>
  );
}
