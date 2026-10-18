// How the phone speaks the agent's lines (AGENT_TTS=browser; web BrowserVoicePanel.tsx): one voice per language
// (English and Malay, "Automatic" picks the best ranked), the echo guard, and the measured start latency of the last
// lines (text ready → speech started). Choices are kept on this device.
import { Fragment, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";

import {
  medianLatency,
  pickVoice,
  voicesFor,
  type BrowserSpeechSettings,
  type SpeechLang,
  type SpeechSample,
  type VoiceOption,
} from "@storelah/shared/capture/speech";

import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { ListDivider } from "@/ui/ListRow";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { DEVICE_REGION } from "./speaker";

const LANGS: { lang: SpeechLang; label: string; none: string }[] = [
  { lang: "en", label: label("English Voice"), none: "No English voice on this phone." },
  { lang: "ms", label: label("Malay Voice"), none: "No Malay voice on this phone; Malay lines use the English voice." },
];

export function VoicePicker({
  voices,
  settings,
  samples,
  speaking,
  onVoice,
  onEchoGuard,
  onStop,
}: {
  voices: VoiceOption[];
  settings: BrowserSpeechSettings;
  samples: SpeechSample[];
  speaking: boolean;
  onVoice: (lang: SpeechLang, uri: string | null) => void;
  onEchoGuard: (on: boolean) => void;
  onStop: () => void;
}) {
  const [open, setOpen] = useState<SpeechLang | null>(null);
  const median = medianLatency(samples);

  return (
    <View style={styles.section} testID="voice-picker">
      <View style={styles.head}>
        <Text variant="heading" style={styles.flex}>
          {label("Agent Voice")}
        </Text>
        {median != null ? (
          <Text variant="caption" tone="ink3" tabular testID="voice-latency">
            starts in {median} ms
          </Text>
        ) : null}
      </View>
      <Card padded={false}>
        {LANGS.map(({ lang, label, none }, i) => {
          const options = voicesFor(voices, lang);
          // The voice NativeSpeaker uses when nothing is picked: the same ranking, with the phone's region on a tie.
          const auto = pickVoice(voices, lang, null, DEVICE_REGION);
          const chosen = options.find((o) => o.uri === settings.voices[lang]) ?? null;
          const expanded = open === lang;
          return (
            <Fragment key={lang}>
              {i > 0 ? <ListDivider icons={false} /> : null}
              {options.length === 0 ? (
                <View style={styles.row}>
                  <Text variant="body" style={styles.flex}>
                    {label}
                  </Text>
                  <Text variant="caption" tone="ink3" style={styles.none}>
                    {none}
                  </Text>
                </View>
              ) : (
                <PressableScale
                  onPress={() => setOpen(expanded ? null : lang)}
                  feedback="opacity"
                  accessibilityRole="button"
                  accessibilityLabel={`${label}, ${chosen?.name ?? "Automatic"}`}
                  accessibilityState={{ expanded }}
                  style={styles.row}
                  testID={`voice-lang-${lang}`}
                >
                  <Text variant="body" style={styles.flex}>
                    {label}
                  </Text>
                  <Text variant="label" tone="ink2" numberOfLines={1} style={styles.picked}>
                    {chosen?.name ?? "Automatic"}
                  </Text>
                  <Icon name={expanded ? "chevronDown" : "chevronRight"} size={16} tone="ink3" />
                </PressableScale>
              )}
              {expanded ? (
                <View accessibilityRole="radiogroup" accessibilityLabel={label}>
                  <Option
                    title="Automatic"
                    detail={auto?.name}
                    selected={!chosen}
                    onPress={() => onVoice(lang, null)}
                    testID={`voice-option-${lang}-auto`}
                  />
                  {options.map((v) => (
                    <Option
                      key={v.uri}
                      title={v.name}
                      detail={v.lang}
                      selected={chosen?.uri === v.uri}
                      onPress={() => onVoice(lang, v.uri)}
                      testID={`voice-option-${lang}-${v.uri}`}
                    />
                  ))}
                </View>
              ) : null}
            </Fragment>
          );
        })}
        <ListDivider icons={false} />
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="body">{label("Mute Mic While It Speaks")}</Text>
            <Text variant="caption">Turn off when you use headphones, so you can talk over it.</Text>
          </View>
          <Switch
            value={settings.echoGuard}
            onValueChange={onEchoGuard}
            accessibilityLabel="Mute the microphone while the agent speaks"
            testID="voice-echo-guard"
          />
        </View>
      </Card>
      {speaking ? (
        <Button label="Stop Speaking" variant="secondary" onPress={onStop} testID="voice-stop-speaking" />
      ) : null}
    </View>
  );
}

function Option({
  title,
  detail,
  selected,
  onPress,
  testID,
}: {
  title: string;
  detail?: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole="radio"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      accessibilityState={{ checked: selected }}
      style={[styles.row, styles.option]}
      testID={testID}
    >
      <View style={styles.flex}>
        <Text variant="body" numberOfLines={1}>
          {title}
        </Text>
        {detail ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="check" size={18} tone="accent" strokeWidth={2} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm },
  head: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
  flex: { flex: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm + 4,
    minHeight: 48,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
  },
  option: { paddingLeft: SPACE.lg + 4, backgroundColor: COLORS.surface },
  picked: { maxWidth: "45%" },
  none: { flex: 1.4, textAlign: "right" },
});
