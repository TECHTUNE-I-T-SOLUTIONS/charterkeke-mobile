import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, StyleSheet, ActivityIndicator, Share, Linking, TextInput } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '@/context/ThemeContext';
import { COLORS } from '@/utils/colors';
import { apiService } from '@/services/api';
import { useAuth } from '@/context/AuthContext';
import { sendLocalNotification } from '@/services/notificationService';
import ConfirmationDialog from '@/components/ui/ConfirmationDialog';
import { useExperienceConsent } from '@/components/ExperienceConsentProvider';
import { recordExperience, submitExperienceHealthCheck } from '@/services/experienceReporting';
import { LegalDocumentView, type LegalDocumentData } from '@/components/LegalDocumentView';

export default function PrivacySettingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ delete?: string }>();
  const { theme, mode } = useTheme();
  const { logout, clearCache } = useAuth();
  const { consent: experienceConsent, requestConsent } = useExperienceConsent();
  const isDark = mode === 'dark';
  const colors = isDark ? COLORS.dark : COLORS.light;
  const [busy, setBusy] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [experienceFeedback, setExperienceFeedback] = useState('');
  const [healthCheckBusy, setHealthCheckBusy] = useState(false);
  const openedDeletePrompt = useRef(false);

  useEffect(() => {
    if (params.delete === '1' && !openedDeletePrompt.current) {
      openedDeletePrompt.current = true;
      setShowDeleteConfirm(true);
    }
  }, [params.delete]);

  const [privacyDocument, setPrivacyDocument] = useState<LegalDocumentData | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(true);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiService.getLegalDocument('privacy').then((response: any) => {
      if (cancelled) return;
      const document = response?.document || response;
      if (!document?.body) throw new Error('The privacy policy is currently unavailable.');
      setPrivacyDocument(document);
    }).catch((error: any) => {
      if (!cancelled) setPrivacyError(error?.message || 'The privacy policy is currently unavailable.');
    }).finally(() => {
      if (!cancelled) setPrivacyLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const downloadMyData = async () => {
    try {
      setBusy(true);
      const [profile, rides, wallet] = await Promise.all([
        apiService.get('/user/profile'),
        apiService.get('/user/ride-history?limit=100').catch(() => ({ rides: [] })),
        apiService.get('/user/wallet').catch(() => ({})),
      ]);

      const payload = {
        exportedAt: new Date().toISOString(),
        profile: (profile as any)?.user || profile,
        rides: (rides as any)?.rides || [],
        wallet,
      };

      const fileUri = `${FileSystem.documentDirectory}charter-keke-my-data-${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload, null, 2));

      await Share.share({
        message: 'Charter Keke data export',
        url: fileUri,
        title: 'Save or share your Charter Keke data',
      });

      await sendLocalNotification('Data saved', 'Your Charter Keke data export is ready.');
      Alert.alert('Saved', 'Your data export has been created. You can now save it to Files or share it.');
    } catch {
      Alert.alert('Download failed', 'We could not prepare your data export right now.');
    } finally {
      setBusy(false);
    }
  };

  const submitExperienceFeedback = async () => {
    if (experienceConsent !== true) {
      requestConsent();
      return;
    }
    if (!experienceFeedback.trim()) return;
    await recordExperience('feedback', 'privacy-settings', 'user_feedback', undefined, experienceFeedback.trim());
    setExperienceFeedback('');
    Alert.alert('Feedback queued', 'Thank you. Your suggestion will be sent for app improvement analysis.');
  };

  const runExperienceHealthCheck = async () => {
    if (experienceConsent !== true) {
      requestConsent();
      return;
    }
    setHealthCheckBusy(true);
    try {
      const submitted = await submitExperienceHealthCheck();
      if (submitted) {
        Alert.alert('Health check submitted', 'Your report was received. Thank you for helping us improve the app.');
      } else {
        Alert.alert('Could not send report', 'Please check your connection and try again.');
      }
    } finally {
      setHealthCheckBusy(false);
    }
  };

  const confirmDeleteAccount = async () => {
    try {
      setBusy(true);
      setShowDeleteConfirm(false);
      await apiService.delete('/user/account');
      if (clearCache) await clearCache();
      await logout();
      router.replace('/auth/welcome');
    } catch {
      Alert.alert('Deletion failed', 'We could not delete your account. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerIcon}>
          <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Privacy & Security</Text>
        <View style={styles.headerIcon} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 28 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + '18' }]}>
            <MaterialCommunityIcons name="shield-lock" size={34} color={colors.primary} />
          </View>
          <Text style={[styles.heroTitle, { color: colors.text }]}>{privacyDocument?.title || 'Privacy Policy'}</Text>
          <Text style={[styles.heroText, { color: colors.textSecondary }]}>
            {privacyDocument?.summary || 'Charter Keke protects rider and driver information while using the data needed to book rides, track trips, support customers, process payments, and keep the platform safe.'}
          </Text>
          {privacyDocument?.published_at ? (
            <View style={[styles.updatedPill, { backgroundColor: colors.primary + '14' }]}>
              <Text style={[styles.updatedText, { color: colors.primary }]}>
                Version {privacyDocument.version} · Updated {new Date(privacyDocument.published_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.section}>
          <LegalDocumentView document={privacyDocument} loading={privacyLoading} error={privacyError} />
        </View>

        <View style={[styles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.noticeTitle, { color: colors.text }]}>Your choices</Text>
          <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
            You can update your profile, control device permissions from your phone settings, manage notification permissions, request support, export your data, or ask us to review eligible account information.
          </Text>
        </View>

        <View style={[styles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.noticeTitle, { color: colors.text }]}>Optional app diagnostics</Text>
          <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
            {experienceConsent === true
              ? 'You allow limited screen usage and error diagnostics to be analyzed by Charter Keke and used to improve the app. Withdrawing consent requests removal of reports already stored for your account.'
              : 'You have not enabled optional screen usage and error diagnostics. No app experience data is sent through this feature.'}
          </Text>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.primary, backgroundColor: colors.card }]}
            onPress={requestConsent}
          >
            <MaterialCommunityIcons name="tune-variant" size={20} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>
              {experienceConsent === true ? 'Change diagnostics choice' : 'Review diagnostics choice'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.primary, backgroundColor: colors.primary, opacity: healthCheckBusy ? 0.7 : 1 }]}
            onPress={runExperienceHealthCheck}
            disabled={healthCheckBusy}
          >
            {healthCheckBusy
              ? <ActivityIndicator color={colors.background} />
              : <MaterialCommunityIcons name="heart-pulse" size={20} color={colors.background} />}
            <Text style={[styles.actionText, { color: colors.background }]}>
              {healthCheckBusy ? 'Analyzing recent app activity…' : 'Run app health check'}
            </Text>
          </TouchableOpacity>
          <Text style={[styles.noticeText, { color: colors.textSecondary, marginTop: 8 }]}>
            Sends recent app errors and consented experience details so Charter Keke can understand issues and improve the app. Personal and payment details are scrubbed where possible.
          </Text>
          <TextInput
            value={experienceFeedback}
            onChangeText={setExperienceFeedback}
            placeholder="Share a suggestion or describe a difficulty (avoid personal details)"
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={800}
            style={[styles.feedbackInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
          />
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.primary, backgroundColor: colors.card, opacity: experienceFeedback.trim() ? 1 : 0.55 }]}
            onPress={submitExperienceFeedback}
            disabled={!experienceFeedback.trim()}
          >
            <MaterialCommunityIcons name="send-outline" size={19} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>Share feedback</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.actions}>
          <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>ACCOUNT CONTROLS</Text>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.primary, backgroundColor: colors.card }]}
            onPress={downloadMyData}
            disabled={busy}
          >
            {busy ? <ActivityIndicator color={colors.primary} /> : <MaterialCommunityIcons name="download" size={20} color={colors.primary} />}
            <Text style={[styles.actionText, { color: colors.primary }]}>Download My Data</Text>
          </TouchableOpacity>

          {/* Web deletion link — required by Google Play */}
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: '#f97316', backgroundColor: colors.card }]}
            onPress={() => Linking.openURL('https://www.charterkeke.com/delete-account')}
          >
            <MaterialCommunityIcons name="web" size={20} color="#f97316" />
            <Text style={[styles.actionText, { color: '#f97316' }]}>Delete Account via Web</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.error || '#ef4444', backgroundColor: colors.card, marginBottom: 60 }]}
            onPress={() => setShowDeleteConfirm(true)}
            disabled={busy}
          >
            <MaterialCommunityIcons name="delete" size={20} color={colors.error || '#ef4444'} />
            <Text style={[styles.actionText, { color: colors.error || '#ef4444' }]}>Delete Account</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <ConfirmationDialog
        visible={showDeleteConfirm}
        title="Delete Account Permanently"
        message="This permanently deletes your Charter Keke account, removes your login access, and logs you out."
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={confirmDeleteAccount}
        cancelText="Keep Account"
        confirmText={busy ? 'Deleting...' : 'Delete Account'}
        isDark={isDark}
        type="danger"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  headerIcon: { width: 24, height: 24 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  hero: { margin: 16, borderRadius: 22, padding: 20, borderWidth: 1, alignItems: 'center' },
  heroIcon: { width: 66, height: 66, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { marginTop: 12, fontSize: 24, fontWeight: '900', textAlign: 'center' },
  heroText: { marginTop: 8, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  updatedPill: { marginTop: 14, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  updatedText: { fontSize: 11, fontWeight: '800' },
  sectionIntro: { paddingHorizontal: 16, marginTop: 4 },
  sectionEyebrow: { fontSize: 11, fontWeight: '900', marginBottom: 8 },
  sectionText: { fontSize: 13, lineHeight: 20 },
  section: { paddingHorizontal: 16, marginTop: 16, gap: 10 },
  infoCard: { borderRadius: 16, padding: 15, borderWidth: 1, flexDirection: 'row', gap: 12 },
  infoIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  infoContent: { flex: 1 },
  infoTitle: { fontSize: 15, fontWeight: '900', marginBottom: 5 },
  infoText: { fontSize: 12, lineHeight: 18 },
  noticeCard: { marginHorizontal: 16, marginTop: 16, borderRadius: 18, padding: 16, borderWidth: 1 },
  noticeTitle: { fontSize: 16, fontWeight: '900', marginBottom: 6 },
  noticeText: { fontSize: 12, lineHeight: 19 },
  actions: { paddingHorizontal: 16, marginTop: 20 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderRadius: 14, paddingVertical: 13, marginTop: 12 },
  actionText: { fontSize: 14, fontWeight: '800' },
  feedbackInput: { minHeight: 84, borderWidth: 1, borderRadius: 13, padding: 12, marginTop: 14, textAlignVertical: 'top', fontSize: 13 },
});
