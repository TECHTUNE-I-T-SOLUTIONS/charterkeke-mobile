import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { BRAND } from '@/utils/colors';
import { apiService } from '@/services/api';
import { LegalDocumentView, type LegalDocumentData } from '@/components/LegalDocumentView';

export function LegalDocumentScreen({ slug, title }: { slug: string; title: string }) {
  const router = useRouter();
  const { theme } = useTheme();
  const [document, setDocument] = React.useState<LegalDocumentData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const response = await apiService.getLegalDocument(slug);
      const data = response?.document || response;
      if (!data?.body) throw new Error('Legal document is unavailable.');
      setDocument(data);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load this legal document.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [slug]);

  React.useEffect(() => { void load(); }, [load]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back">
          <MaterialCommunityIcons name="arrow-left" size={24} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>{document?.title || title}</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={BRAND.primary} />}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <View style={styles.content}>
          <LegalDocumentView document={document} loading={loading} error={error} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1 },
  backBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  content: { paddingHorizontal: 20, paddingVertical: 16 },
});
