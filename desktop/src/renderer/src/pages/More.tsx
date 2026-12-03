import type { Navigate } from '../App';
import { useSettings } from '../state';
import { Row, Section, Switch } from '../ui';
import logo from '../assets/logo.png';

export function MorePage({ go }: { go: Navigate }) {
  const { settings, update } = useSettings();
  return (
    <div className="page more">
      <div className="more-logo">
        <img src={logo} alt="LNReader" />
      </div>
      <Section>
        <Row
          icon="downloadedOnly"
          label="Downloaded only"
          desc="Filters all novels in your library"
          onClick={() => update({ downloadedOnly: !settings.downloadedOnly })}
        >
          <Switch
            checked={settings.downloadedOnly}
            onChange={downloadedOnly => update({ downloadedOnly })}
          />
        </Row>
        <Row
          icon="incognito"
          label="Incognito mode"
          desc="Pauses reading history"
          onClick={() => update({ incognito: !settings.incognito })}
        >
          <Switch
            checked={settings.incognito}
            onChange={incognito => update({ incognito })}
          />
        </Row>
      </Section>
      <Section>
        <Row
          icon="tasks"
          label="Task queue"
          onClick={() => go({ name: 'tasks' })}
        />
        <Row
          icon="downloads"
          label="Downloads"
          onClick={() => go({ name: 'downloads' })}
        />
        <Row
          icon="categories"
          label="Categories"
          onClick={() => go({ name: 'categories' })}
        />
        <Row
          icon="stats"
          label="Statistics"
          onClick={() => go({ name: 'stats' })}
        />
      </Section>
      <Section>
        <Row
          icon="settings"
          label="Settings"
          onClick={() => go({ name: 'settings' })}
        />
        <Row icon="about" label="About" onClick={() => go({ name: 'about' })} />
      </Section>
    </div>
  );
}
