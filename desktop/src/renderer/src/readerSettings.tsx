// Reader options, shown in the reader's side panel and in Settings → Reader.
import { useEffect, useState } from 'react';
import { DEFAULT_READER } from '@shared/settings';
import { useSettings } from './state';
import { READER_FONTS, READER_PRESETS } from './themes';
import { Row, Section, Segmented, SelectRow, SliderRow, SwitchRow } from './ui';

export type ReaderTab = 'display' | 'colors' | 'behaviour' | 'tts' | 'advanced';

export function ReaderSettingsTabs({
  tab,
  onTab,
}: {
  tab: ReaderTab;
  onTab: (t: ReaderTab) => void;
}) {
  return (
    <Segmented
      value={tab}
      onChange={onTab}
      options={[
        { value: 'display', label: 'Text' },
        { value: 'colors', label: 'Colours' },
        { value: 'behaviour', label: 'Reading' },
        { value: 'tts', label: 'Read aloud' },
        { value: 'advanced', label: 'Advanced' },
      ]}
    />
  );
}

export function ReaderSettingsBody({ tab }: { tab: ReaderTab }) {
  const { settings, updateReader } = useSettings();
  const r = settings.reader;
  const voices = useVoices();

  if (tab === 'display')
    return (
      <Section>
        <SelectRow
          label="Font"
          value={r.font}
          options={READER_FONTS.map(f => ({ value: f.family, label: f.name }))}
          onChange={font => updateReader({ font })}
        />
        <SliderRow
          label="Text size"
          value={r.fontSize}
          min={12}
          max={40}
          format={v => v + ' px'}
          onChange={fontSize => updateReader({ fontSize })}
        />
        <SliderRow
          label="Line height"
          value={r.lineHeight}
          min={1}
          max={2.6}
          step={0.05}
          format={v => v.toFixed(2)}
          onChange={lineHeight => updateReader({ lineHeight })}
        />
        <SliderRow
          label="Paragraph spacing"
          value={r.paragraphSpacing}
          min={0}
          max={3}
          step={0.1}
          format={v => v.toFixed(1) + ' em'}
          onChange={paragraphSpacing => updateReader({ paragraphSpacing })}
        />
        <SliderRow
          label="Text width"
          value={r.width}
          min={400}
          max={1600}
          step={20}
          format={v => v + ' px'}
          onChange={width => updateReader({ width })}
        />
        <SliderRow
          label="Side margins"
          value={r.padding}
          min={0}
          max={120}
          step={4}
          format={v => v + ' px'}
          onChange={padding => updateReader({ padding })}
        />
        <Row label="Alignment">
          <Segmented
            value={r.textAlign}
            onChange={textAlign => updateReader({ textAlign })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'justify', label: 'Justify' },
              { value: 'center', label: 'Centre' },
            ]}
          />
        </Row>
        <SwitchRow
          label="Remove extra spacing"
          desc="Drops empty paragraphs and repeated line breaks"
          checked={r.removeExtraSpacing}
          onChange={removeExtraSpacing => updateReader({ removeExtraSpacing })}
        />
      </Section>
    );

  if (tab === 'colors')
    return (
      <Section>
        <div className="presets">
          {READER_PRESETS.map(p => (
            <button
              key={p.bg + p.fg}
              className={
                'preset' + (r.bg === p.bg && r.fg === p.fg ? ' on' : '')
              }
              style={{ background: p.bg, color: p.fg }}
              onClick={() => updateReader({ bg: p.bg, fg: p.fg })}
              title="Use these colours"
            >
              Aa
            </button>
          ))}
        </div>
        <Row label="Background colour">
          <input
            type="color"
            value={r.bg.slice(0, 7)}
            onChange={e => updateReader({ bg: e.target.value })}
          />
        </Row>
        <Row label="Text colour">
          <input
            type="color"
            value={r.fg.slice(0, 7)}
            onChange={e => updateReader({ fg: e.target.value })}
          />
        </Row>
      </Section>
    );

  if (tab === 'behaviour')
    return (
      <Section>
        <Row
          label="Reading mode"
          desc="Pages: the wheel and keys move one screen at a time"
        >
          <Segmented
            value={r.pageMode}
            onChange={pageMode => updateReader({ pageMode })}
            options={[
              { value: 'scroll', label: 'Scroll' },
              { value: 'pages', label: 'Pages' },
            ]}
          />
        </Row>
        <SwitchRow
          label="Click edges to turn"
          desc="Click the left or right third of the page to go back or forward a screen"
          checked={r.tapToTurn}
          onChange={tapToTurn => updateReader({ tapToTurn })}
        />
        <SwitchRow
          label="Scroll on into the next chapter"
          desc="At the end of a chapter, keep scrolling to open the next one"
          checked={r.scrollToNext}
          onChange={scrollToNext => updateReader({ scrollToNext })}
        />
        <SwitchRow
          label="Hide bars while reading"
          desc="Move the mouse to show them again"
          checked={r.autoHideBars}
          onChange={autoHideBars => updateReader({ autoHideBars })}
        />
        <SwitchRow
          label="Show progress"
          checked={r.showProgress}
          onChange={showProgress => updateReader({ showProgress })}
        />
        <SwitchRow
          label="Show seekbar"
          checked={r.showSeekbar}
          onChange={showSeekbar => updateReader({ showSeekbar })}
        />
        <SwitchRow
          label="Show clock"
          checked={r.showClock}
          onChange={showClock => updateReader({ showClock })}
        />
        <SliderRow
          label="Auto-scroll speed"
          value={r.autoScrollSpeed}
          min={5}
          max={300}
          step={5}
          format={v => v + ' px/s'}
          onChange={autoScrollSpeed => updateReader({ autoScrollSpeed })}
        />
        <SliderRow
          label="Mark chapter read at"
          value={r.markReadAt}
          min={50}
          max={100}
          format={v => v + '%'}
          onChange={markReadAt => updateReader({ markReadAt })}
        />
      </Section>
    );

  if (tab === 'tts')
    return (
      <Section>
        <SelectRow
          label="Voice"
          value={r.ttsVoice}
          options={[
            { value: '', label: 'System default' },
            ...voices.map(v => ({
              value: v.name,
              label: `${v.name} (${v.lang})`,
            })),
          ]}
          onChange={ttsVoice => updateReader({ ttsVoice })}
        />
        <SliderRow
          label="Speed"
          value={r.ttsRate}
          min={0.5}
          max={3}
          step={0.1}
          format={v => v.toFixed(1) + '×'}
          onChange={ttsRate => updateReader({ ttsRate })}
        />
        <SliderRow
          label="Pitch"
          value={r.ttsPitch}
          min={0.5}
          max={2}
          step={0.1}
          format={v => v.toFixed(1)}
          onChange={ttsPitch => updateReader({ ttsPitch })}
        />
        <p className="muted small">
          Uses the voices installed in Windows (Settings → Time &amp; language →
          Speech adds more). Reading continues into the next chapter.
        </p>
      </Section>
    );

  return (
    <Section>
      <Row
        label="Hide text"
        desc="Text to remove from every chapter, one per line (e.g. a site's watermark)"
      />
      <textarea
        className="code-input"
        rows={4}
        value={r.hideText}
        placeholder={'Read the latest chapters at example.com\nTranslator: …'}
        onChange={e => updateReader({ hideText: e.target.value })}
      />
      <Row
        label="Custom CSS"
        desc="Applied to the chapter text (e.g. p { text-indent: 2em; })"
      />
      <textarea
        className="code-input"
        rows={6}
        spellCheck={false}
        value={r.customCSS}
        placeholder="p { text-indent: 2em; }"
        onChange={e => updateReader({ customCSS: e.target.value })}
      />
      <div className="actions">
        <button
          className="btn ghost"
          onClick={() => updateReader({ ...DEFAULT_READER })}
        >
          Reset all reader settings
        </button>
      </div>
    </Section>
  );
}

export function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : [],
  );
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const on = () => setVoices(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', on);
    on();
    return () => speechSynthesis.removeEventListener('voiceschanged', on);
  }, []);
  return voices;
}
