import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatHandoffTrailLine, reconstructHandoffTrail } from '../jobHandoffTrail';
import { theme } from '../theme';

export function jobHandoffTrailFromRow(row) {
  if (Array.isArray(row?.handoff_trail) && row.handoff_trail.length) return row.handoff_trail;
  return reconstructHandoffTrail({
    department: row?.department,
    storedTrail: row?.handoff_trail,
    sentByAlias: row?.sent_by_alias || row?.sent_by_name,
    acceptedByAlias: row?.accepted_by_alias,
    paintingAcceptedAlias: row?.painting_accepted_by_alias,
    queuedByAlias: row?.queued_by_alias,
    driverName: row?.driver_name,
    deliveredByAlias: row?.delivered_by_alias,
    adminStage: row?.delivery_admin_stage,
  });
}

export default function JobHandoffTrailInlay({
  row,
  locale = 'en',
  tUi = (key) => key,
  textAlign = 'left',
}) {
  const [open, setOpen] = useState(false);
  const steps = jobHandoffTrailFromRow(row);

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        style={styles.btn}
        accessibilityRole="button"
        accessibilityLabel={tUi('handoffTrailBtn', locale)}
      >
        <Text style={[styles.btnText, { textAlign }]}>
          {tUi('handoffTrailBtn', locale)} {open ? '▴' : '▾'}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.panel}>
          <Text style={[styles.title, { textAlign }]}>{tUi('handoffTrailTitle', locale)}</Text>
          {steps.length ? steps.map((step, idx) => (
            <View key={`${step.key}-${idx}`}>
              {idx > 0 ? <Text style={[styles.arrow, { textAlign }]}>↡</Text> : null}
              <Text style={[styles.line, { textAlign }]}>
                {formatHandoffTrailLine(step, tUi, locale)}
              </Text>
            </View>
          )) : (
            <Text style={[styles.line, { textAlign }]}>{tUi('handoffTrailEmpty', locale) || 'No handoff history yet'}</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  btn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border || '#cbd5e1',
    backgroundColor: theme.surface || '#f8fafc',
  },
  btnText: {
    fontSize: 12,
    fontWeight: '800',
    color: theme.primary || '#1d4ed8',
  },
  panel: {
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  title: {
    fontSize: 12,
    fontWeight: '800',
    color: '#334155',
    marginBottom: 6,
  },
  line: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    lineHeight: 20,
  },
  arrow: {
    fontSize: 16,
    color: '#64748b',
    marginVertical: 2,
  },
});
