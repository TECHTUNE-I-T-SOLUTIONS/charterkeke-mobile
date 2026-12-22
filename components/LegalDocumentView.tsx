import React from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { BRAND, COLORS } from '@/utils/colors';
import { inlineRuns, parseLegalMarkdown } from '@/utils/legalMarkdown';

export interface LegalDocumentData {
  id: string;
  slug: string;
  title: string;
  summary?: string | null;
  body: string;
  version: number;
  effective_at?: string;
  published_at?: string | null;
}

function Runs({ text, style }: { text: string; style: any }) {
  const { theme } = useTheme();
  return (
    <Text style={style}>
      {inlineRuns(text).map((run, index) => (
        <Text
          key={index}
          onPress={run.link ? () => void Linking.openURL(run.link!) : undefined}
          style={[
            run.bold && styles.bold,
            run.italic && styles.italic,
            run.mono && styles.mono,
            run.link && { color: BRAND.primary, textDecorationLine: 'underline' },
          ]}
        >
          {run.text}
        </Text>
      ))}
    </Text>
  );
}

export function LegalDocumentView({
  document,
  loading = false,
  error = null,
}: {
  document: LegalDocumentData | null;
  loading?: boolean;
  error?: string | null;
}) {
  const { theme, mode } = useTheme();
  const colors = mode === 'dark' ? COLORS.dark : COLORS.light;
  const blocks = React.useMemo(() => parseLegalMarkdown(document?.body || ''), [document?.body]);

  if (loading) {
    return <View style={styles.state}><ActivityIndicator size="large" color={BRAND.primary} /></View>;
  }
  if (error) {
    return (
      <View style={styles.state}>
        <Text style={{ color: colors.error || '#e5484d' }}>{error}</Text>
      </View>
    );
  }
  if (!document) return null;

  const date = document.published_at || document.effective_at;
  return (
    <View>
      {date ? (
        <Text style={[styles.version, { color: theme.colors.textSecondary }]}>
          Version {document.version} · Effective {new Date(date).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}
        </Text>
      ) : null}
      {document.summary ? (
        <View style={[styles.summary, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
          <Runs text={document.summary} style={[styles.summaryText, { color: theme.colors.textPrimary }]} />
        </View>
      ) : null}
      {blocks.map((block, index) => {
        if (block.type === 'divider') {
          return <View key={index} style={[styles.divider, { backgroundColor: theme.colors.border }]} />;
        }
        if (block.type === 'heading') {
          return (
            <Text key={index} style={[styles.heading, { color: theme.colors.textPrimary }]}>
              {block.text}
            </Text>
          );
        }
        if (block.type === 'bullet' || block.type === 'numbered') {
          return (
            <View key={index} style={styles.listRow}>
              <Text style={[styles.bullet, { color: theme.colors.textSecondary }]}>{block.type === 'bullet' ? '•' : '•'}</Text>
              <View style={{ flex: 1 }}>
                <Runs text={block.text} style={[styles.body, { color: theme.colors.textSecondary }]} />
              </View>
            </View>
          );
        }
        if (block.type === 'quote') {
          return (
            <View key={index} style={[styles.quote, { borderColor: BRAND.primary }]}>
              <Runs text={block.text} style={[styles.body, { color: theme.colors.textSecondary }]} />
            </View>
          );
        }
        return (
          <View key={index} style={styles.paragraph}>
            <Runs text={block.text} style={[styles.body, { color: theme.colors.textSecondary }]} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  state: { padding: 32, alignItems: 'center', justifyContent: 'center' },
  version: { fontSize: 12, marginBottom: 16 },
  summary: { padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 20 },
  summaryText: { fontSize: 13, lineHeight: 19 },
  heading: { fontSize: 16, fontWeight: '700', marginTop: 20, marginBottom: 8 },
  paragraph: { marginBottom: 12 },
  body: { fontSize: 13, lineHeight: 20 },
  listRow: { flexDirection: 'row', marginBottom: 8, gap: 8 },
  bullet: { fontSize: 13, lineHeight: 20 },
  quote: { borderLeftWidth: 3, paddingLeft: 12, marginVertical: 12 },
  divider: { height: 1, marginVertical: 16 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  mono: { fontFamily: 'monospace' },
});
