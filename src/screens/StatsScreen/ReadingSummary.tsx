import { StyleSheet, Text, View } from 'react-native';
import dayjs from 'dayjs';

import { getString } from '@i18n/translations';
import type { ReadingTimeSummary } from '@database/queries/ReadingTimeQueries';
import type { ThemeColors } from '@theme/types';

import { formatTimeShort } from './utils';

const CHART_HEIGHT = 96;

interface ReadingSummaryProps {
  summary: ReadingTimeSummary;
  theme: ThemeColors;
}

export const ReadingSummary: React.FC<ReadingSummaryProps> = ({
  summary,
  theme,
}) => {
  const max = Math.max(...summary.days.map(d => d.ms), 1);
  const lastIndex = summary.days.length - 1;
  const cards = [
    { label: getString('statsScreen.today'), ms: summary.todayMs },
    { label: getString('statsScreen.last7Days'), ms: summary.last7Ms },
    { label: getString('statsScreen.last30Days'), ms: summary.last30Ms },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.cards}>
        {cards.map(card => (
          <View
            key={card.label}
            style={[styles.card, { backgroundColor: theme.surfaceVariant }]}
          >
            <Text style={[styles.cardValue, { color: theme.onSurface }]}>
              {formatTimeShort(card.ms)}
            </Text>
            <Text
              style={[styles.cardLabel, { color: theme.onSurfaceVariant }]}
              numberOfLines={1}
            >
              {card.label}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.streakRow}>
        <Text style={[styles.streakLabel, { color: theme.onSurface }]}>
          {getString('statsScreen.streak')}
        </Text>
        <Text style={[styles.streakValue, { color: theme.primary }]}>
          {getString('statsScreen.streakDays', { count: summary.streak })}
        </Text>
        <Text style={[styles.streakBest, { color: theme.onSurfaceVariant }]}>
          {getString('statsScreen.bestStreak', {
            days: getString('statsScreen.streakDays', {
              count: summary.bestStreak,
            }),
          })}
        </Text>
      </View>

      <View
        style={styles.chart}
        accessible
        accessibilityLabel={`${getString(
          'statsScreen.last30Days',
        )}: ${formatTimeShort(summary.last30Ms)}`}
      >
        {summary.days.map((d, i) => (
          <View key={d.day} style={styles.barSlot}>
            <View
              style={[
                styles.bar,
                {
                  height:
                    d.ms > 0 ? Math.max(3, (d.ms / max) * CHART_HEIGHT) : 2,
                  backgroundColor:
                    d.ms > 0 ? theme.primary : theme.outlineVariant,
                  opacity: d.ms > 0 && i !== lastIndex ? 0.6 : 1,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.chartAxis}>
        <Text style={[styles.axisText, { color: theme.onSurfaceVariant }]}>
          {dayjs(summary.days[0]?.day).format('MMM D')}
        </Text>
        <Text style={[styles.axisText, { color: theme.onSurfaceVariant }]}>
          {getString('statsScreen.today')}
        </Text>
      </View>
      <Text style={[styles.note, { color: theme.onSurfaceVariant }]}>
        {summary.since
          ? getString('statsScreen.dailyLogSince', {
              date: dayjs(summary.since).format('LL'),
            })
          : getString('statsScreen.dailyLogEmpty')}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 24,
  },
  cards: {
    flexDirection: 'row',
    gap: 8,
  },
  card: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  cardValue: {
    fontSize: 18,
    fontWeight: '700',
  },
  cardLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 16,
    gap: 8,
  },
  streakLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  streakValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  streakBest: {
    fontSize: 12,
    marginLeft: 'auto',
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: CHART_HEIGHT,
    marginTop: 16,
  },
  barSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
  },
  bar: {
    width: '70%',
    borderRadius: 2,
  },
  chartAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  axisText: {
    fontSize: 11,
  },
  note: {
    fontSize: 11,
    marginTop: 8,
  },
});
