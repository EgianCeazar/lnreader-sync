import { PageHeader, Row, Section } from '../ui';
import { useAsync } from '../util';
import logo from '../assets/logo.png';
import { UpdateRow } from '../updates';

const REPO = 'https://github.com/EgianCeazar/lnreader-sync';

export function AboutPage({ back }: { back?: () => void }) {
  const info = useAsync(() => window.api.getAppInfo(), []);
  const open = (url: string) => window.api.openExternal(url);
  return (
    <div className="page narrow">
      <PageHeader title="About" back={back} />
      <div className="more-logo">
        <img src={logo} alt="LNReader" />
      </div>
      <Section>
        <Row
          label="Version"
          desc={info.data ? `LNReader Desktop ${info.data.version}` : '…'}
        />
        <UpdateRow />
        <Row
          label="Built on"
          desc={
            info.data
              ? `Electron ${info.data.electron} · Chromium ${info.data.chrome}`
              : '…'
          }
        />
        <Row
          icon="folder"
          label="Data folder"
          desc={info.data?.dataDir}
          onClick={() => window.api.openDataFolder()}
        />
        <Row
          icon="about"
          label="Error log"
          desc="Send logs/main.log when reporting a problem"
          onClick={() => window.api.openLogFolder()}
        />
      </Section>
      <Section>
        <Row
          icon="github"
          label="LNReader Sync on GitHub"
          desc="Source code, downloads, issues"
          onClick={() => open(REPO)}
        />
        <Row
          icon="openExternal"
          label="Releases"
          desc="Downloads and what's new in each version"
          onClick={() => open(REPO + '/releases')}
        />
        <Row
          icon="about"
          label="Privacy policy"
          onClick={() => open(REPO + '/blob/sync/PRIVACY.md')}
        />
        <Row
          icon="openExternal"
          label="LNReader (the original Android app)"
          onClick={() => open('https://github.com/lnreader/lnreader')}
        />
      </Section>
    </div>
  );
}
