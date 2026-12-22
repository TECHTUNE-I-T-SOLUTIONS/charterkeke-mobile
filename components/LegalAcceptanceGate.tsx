import React from 'react';
import { ActivityIndicator, AppState, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@/context/ThemeContext';
import { BRAND, COLORS } from '@/utils/colors';
import { useAuth } from '@/context/AuthContext';
import { apiService } from '@/services/api';
import { LegalDocumentView, type LegalDocumentData } from '@/components/LegalDocumentView';

const LEGAL_ACKNOWLEDGEMENT_KEY = '@charter_keke_legal_acknowledgements';

// Helper functions for local storage
async function getAcknowledgedDocumentIds(): Promise<Set<string>> {
  try {
    const stored = await AsyncStorage.getItem(LEGAL_ACKNOWLEDGEMENT_KEY);
    if (!stored) return new Set();
    const ids = JSON.parse(stored);
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

async function saveAcknowledgedDocumentId(id: string): Promise<void> {
  try {
    const current = await getAcknowledgedDocumentIds();
    current.add(id);
    await AsyncStorage.setItem(LEGAL_ACKNOWLEDGEMENT_KEY, JSON.stringify(Array.from(current)));
  } catch (error) {
    console.error('Failed to save legal acknowledgement:', error);
  }
}

export function LegalAcceptanceGate() {
  const { user, isLoading: authLoading } = useAuth();
  const { theme, mode } = useTheme();
  const colors = mode === 'dark' ? COLORS.dark : COLORS.light;
  const [pending, setPending] = React.useState<LegalDocumentData[]>([]);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [agreeing, setAgreeing] = React.useState(false);
  const [agreementChecked, setAgreementChecked] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [acknowledgedIds, setAcknowledgedIds] = React.useState<Set<string>>(new Set());

  const loadAcknowledgedIds = React.useCallback(async () => {
    const ids = await getAcknowledgedDocumentIds();
    setAcknowledgedIds(ids);
  }, []);

  const load = React.useCallback(async () => {
    if (authLoading || !user) return;
    setLoading(true);
    try {
      const response = await apiService.getPendingLegalDocuments();
      const documents = response?.documents || response?.data || [];
      if (!Array.isArray(documents)) throw new Error('Unexpected response from the server');
      
      // Filter out already acknowledged documents
      const unacknowledged = documents.filter((doc: LegalDocumentData) => !acknowledgedIds.has(doc.id));
      setPending(unacknowledged);
      setActiveIndex(0);
      setAgreementChecked(false);
      setError(null);
    } catch (caught) {
      const status = (caught as any)?.response?.status ?? (caught as any)?.status;
      if (status === 401 || status === 403) {
        setPending([]);
        setError(null);
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not check for legal updates.');
      }
    } finally {
      setLoading(false);
    }
  }, [authLoading, user, acknowledgedIds]);

  React.useEffect(() => { void loadAcknowledgedIds(); }, [loadAcknowledgedIds]);
  React.useEffect(() => { void load(); }, [load, refreshKey]);

  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !authLoading && user) void load();
    });
    return () => subscription.remove();
  }, [authLoading, load, user]);

  if (authLoading || !user) return null;

  const current = pending[activeIndex] || null;
  const agree = async () => {
    if (!current || !agreementChecked || agreeing) return;
    setAgreeing(true);
    setError(null);
    try {
      await apiService.acknowledgeLegalDocument(current.id);
      // Save to local storage
      await saveAcknowledgedDocumentId(current.id);
      // Update local state
      setAcknowledgedIds((prev) => new Set([...prev, current.id]));
      // Reload pending documents
      const remaining = await apiService.getPendingLegalDocuments();
      const documents = remaining?.documents || remaining?.data || [];
      const unacknowledged = documents.filter((doc: LegalDocumentData) => !acknowledgedIds.has(doc.id) && doc.id !== current.id);
      setPending(Array.isArray(unacknowledged) ? unacknowledged : []);
      setActiveIndex(0);
      setAgreementChecked(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save your agreement. Please try again.');
    } finally {
      setAgreeing(false);
    }
  };

  return (
    <Modal visible={loading || Boolean(current) || Boolean(error)} transparent animationType="fade" statusBarTranslucent>
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.75)' }]}>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.eyebrow, { color: BRAND.primary }]}>IMPORTANT LEGAL UPDATE</Text>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            Please read and agree to the new legal terms
          </Text>
          <Text style={[styles.intro, { color: theme.colors.textSecondary }]}>
            These terms explain your rights, your responsibilities, and how Charter Keke handles your data and safety. You must review and accept each updated document before you can continue using the app.
          </Text>
          {pending.length > 1 ? (
            <Text style={[styles.counter, { color: theme.colors.textSecondary }]}>
              Document {activeIndex + 1} of {pending.length}
            </Text>
          ) : null}
          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={BRAND.primary} style={{ marginVertical: 28 }} />
            ) : (
              <>
                <LegalDocumentView document={current} error={error} />
                {error ? (
                  <TouchableOpacity onPress={() => { setError(null); setRefreshKey((key) => key + 1); }} style={styles.retry}>
                    <Text style={[styles.retryText, { color: BRAND.primary }]}>Try again</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </ScrollView>
          {!loading && current && !error ? (
            <>
              <TouchableOpacity style={styles.checkRow} onPress={() => setAgreementChecked((checked) => !checked)}>
                <View style={[styles.checkbox, { borderColor: BRAND.primary, backgroundColor: agreementChecked ? BRAND.primary : 'transparent' }]}>
                  {agreementChecked ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
                <Text style={[styles.checkLabel, { color: theme.colors.textPrimary }]}>
                  I have read and agree to {current.title || 'these terms'}, version {current.version}.
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: BRAND.primary, opacity: agreementChecked && !agreeing ? 1 : 0.5 }]}
                onPress={() => void agree()}
                disabled={!agreementChecked || agreeing}
              >
                {agreeing ? <ActivityIndicator color={colors.background} /> : <Text style={[styles.buttonText, { color: colors.background }]}>Agree and continue</Text>}
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { width: '100%', maxHeight: '88%', borderRadius: 20, borderWidth: 1, padding: 20 },
  eyebrow: { fontSize: 11, fontWeight: '900', letterSpacing: 1, marginBottom: 6 },
  title: { fontSize: 20, fontWeight: '900', marginBottom: 8 },
  intro: { fontSize: 13, lineHeight: 19, marginBottom: 8 },
  counter: { fontSize: 12, fontWeight: '700', marginBottom: 8 },
  body: { minHeight: 120, maxHeight: 380 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkmark: { color: '#fff', fontSize: 15, fontWeight: '900' },
  checkLabel: { flex: 1, fontSize: 12, lineHeight: 18 },
  button: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  buttonText: { fontSize: 15, fontWeight: '900' },
  retry: { padding: 12, alignItems: 'center' },
  retryText: { fontWeight: '800' },
});
