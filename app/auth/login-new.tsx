import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  Dimensions,
  Animated,
  StatusBar,
  Modal,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@context/AuthContext';
import { useTheme } from '@context/ThemeContext';
import { ThemeToggle } from '@components/ThemeToggle';
import { BRAND } from '@utils/colors';
import { apiService } from '@/services/api';
import { LegalDocumentView } from '@/components/LegalDocumentView';

const { width } = Dimensions.get('window');
const scale = (size: number) => (width / 375) * size;

// InputField component moved outside to prevent re-creation on every render
const InputField = React.memo(function InputField({
  label,
  value,
  onChangeText,
  error,
  icon,
  secureTextEntry,
  fieldKey,
  rightIcon,
  onRightPress,
  isFocused,
  onFocus,
  onBlur,
  theme,
  placeholder,
  keyboardType,
  returnKeyType,
  onSubmitEditing,
  inputRef,
}: any) {
  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.label, { color: theme.colors.textSecondary }]}>{label}</Text>
      <View style={[
        styles.inputContainer,
        {
          backgroundColor: theme.colors.inputBackground,
          borderColor: error ? theme.colors.error : (isFocused ? BRAND.primary : theme.colors.inputBorder),
          borderWidth: isFocused ? 1.5 : 1,
        }
      ]}>
        <MaterialCommunityIcons
          name={icon}
          size={20}
          color={isFocused ? BRAND.primary : theme.colors.textTertiary}
          style={styles.inputIcon}
        />
        <TextInput
          ref={inputRef}
          style={[styles.input, { color: theme.colors.textPrimary }]}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={secureTextEntry}
          placeholderTextColor={theme.colors.inputPlaceholder}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder={placeholder}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {rightIcon && (
          <TouchableOpacity onPress={onRightPress} style={styles.rightIcon}>
            <MaterialCommunityIcons name={rightIcon} size={20} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
      {error && <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>}
    </View>
  );
});

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { login, isLoading } = useAuth();
  const { theme } = useTheme();

  const [phone, setPhone] = useState('+234');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [focusedInput, setFocusedInput] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | 'agreement' | null>(null);
  const [legalDocument, setLegalDocument] = useState<any>(null);
  const [legalLoading, setLegalLoading] = useState(false);
  const [legalError, setLegalError] = useState<string | null>(null);

  const passwordInputRef = useRef<TextInput>(null);

  const openLegalDocument = useCallback(async (slug: 'terms' | 'privacy' | 'agreement') => {
    setLegalModal(slug);
    setLegalDocument(null);
    setLegalError(null);
    setLegalLoading(true);
    try {
      const response = await apiService.getLegalDocument(slug);
      const document = response?.document || response;
      if (!document?.body) throw new Error('This document is currently unavailable.');
      setLegalDocument(document);
    } catch (error: any) {
      setLegalError(error?.message || 'This document is currently unavailable.');
    } finally {
      setLegalLoading(false);
    }
  }, []);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  React.useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 50, friction: 8, useNativeDriver: true }),
    ]).start();
  }, []);

  const validateForm = () => {
    const newErrors: Record<string, string> = {};
    if (phone.length < 10) newErrors.phone = 'Enter a valid phone number';
    if (password.length < 6) newErrors.password = 'Password is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (!validateForm()) return;
    try {
      const loggedInUser = await login(phone, password);
      if (!loggedInUser) {
        throw new Error('Login response did not include a user. Please try again.');
      }
      if (loggedInUser?.role === 'driver') {
        if ((loggedInUser as any)?.isVerified === false || (loggedInUser as any)?.verificationStatus === 'pending') {
          router.replace('/driver/awaiting-verification');
        } else {
          router.replace('/driver/home');
        }
      }
      else if (loggedInUser?.role === 'rider') router.replace('/rider/booking');
      else {
        setErrors({ submit: 'Unknown account type. Please contact support.' });
      }
    } catch (error: any) {
      setErrors({ submit: error?.message || 'Invalid credentials. Please try again.' });
    }
  };

  const handleFocus = useCallback((field: string) => {
    setFocusedInput(field);
  }, []);

  const handleBlur = useCallback(() => {
    setFocusedInput(null);
  }, []);

  const normalizePhoneInput = (value: string) => {
    const cleaned = value.replace(/[^\d+]/g, '');
    if (!cleaned) return '';
    if (cleaned.startsWith('+')) return cleaned;
    if (cleaned.startsWith('234')) return `+${cleaned}`;
    if (cleaned.startsWith('0')) return `+234${cleaned.slice(1)}`;
    return cleaned;
  };

  const isLight = theme.mode === 'light';

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <ThemeToggle top={insets.top + 16} right={20} />

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={[styles.content, { flexGrow: 1 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets
          >
            
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <MaterialCommunityIcons name="arrow-left" size={24} color={theme.colors.textPrimary} />
            </TouchableOpacity>

            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: insets.top }}>
              <Image source={require('@/assets/ios-app-icon-1024.png')} style={[{ width: scale(96), height: scale(96), borderRadius: scale(24), marginBottom: scale(16) }]} resizeMode="contain" />
              <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Welcome Back</Text>
              <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
                Sign in to continue your journey
              </Text>

              <View style={[styles.formCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
                <InputField
                  label="Phone Number (with country code +234)"
                  value={phone}
                  onChangeText={(text: string) => setPhone(normalizePhoneInput(text))}
                  icon="phone-outline"
                  fieldKey="phone"
                  error={errors.phone}
                  isFocused={focusedInput === 'phone'}
                  onFocus={() => handleFocus('phone')}
                  onBlur={handleBlur}
                  theme={theme}
                  placeholder="+234 80 1234 5678"
                  keyboardType="phone-pad"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                />

                <InputField
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  icon="lock-outline"
                  secureTextEntry={!showPassword}
                  fieldKey="password"
                  error={errors.password}
                  isFocused={focusedInput === 'password'}
                  onFocus={() => handleFocus('password')}
                  onBlur={handleBlur}
                  theme={theme}
                  placeholder=""
                  keyboardType="default"
                  rightIcon={showPassword ? "eye-off-outline" : "eye-outline"}
                  onRightPress={() => setShowPassword(!showPassword)}
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                  inputRef={passwordInputRef}
                />

                <TouchableOpacity 
                  onPress={() => router.push('/auth/reset-password')}
                  style={styles.forgotBtn}
                >
                  <Text style={[styles.forgotText, { color: BRAND.primary }]}>Forgot Password?</Text>
                </TouchableOpacity>

                {errors.submit && (
                  <View style={[styles.errorBanner, { backgroundColor: isLight ? '#FEF2F2' : '#450a0a' }]}>
                    <MaterialCommunityIcons name="alert-circle" size={18} color={theme.colors.error} />
                    <Text style={[styles.errorBannerText, { color: theme.colors.error }]}>{errors.submit}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.loginBtn, { backgroundColor: BRAND.primary, opacity: isLoading ? 0.7 : 1 }]}
                  onPress={handleLogin}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color="#000" />
                  ) : (
                    <Text style={styles.loginBtnText}>Sign In</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.consentWrap}>
                  <Text style={[styles.consentText, { color: theme.colors.textSecondary }]}>
                    By logging in, you agree to our{' '}
                    <Text style={[styles.consentLink, { color: BRAND.primary }]} onPress={() => void openLegalDocument('terms')}>
                      Terms of Use
                    </Text>
                    ,{' '}
                    <Text style={[styles.consentLink, { color: BRAND.primary }]} onPress={() => void openLegalDocument('privacy')}>
                      Privacy Policy
                    </Text>
                    {' '}and{' '}
                    <Text style={[styles.consentLink, { color: BRAND.primary }]} onPress={() => void openLegalDocument('agreement')}>
                      User Agreement
                    </Text>
                    .
                  </Text>
                </View>

                <View style={styles.footer}>
                  <Text style={[styles.footerText, { color: theme.colors.textSecondary }]}>
                    Don't have an account?{' '}
                  </Text>
                  <TouchableOpacity onPress={() => router.push('/auth/signup-new')}>
                    <Text style={[styles.footerLink, { color: BRAND.primary }]}>Sign Up</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <Modal
        visible={Boolean(legalModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setLegalModal(null)}
        statusBarTranslucent
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.legalCard, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.legalHeader}>
              <View style={[styles.legalIcon, { backgroundColor: isLight ? '#FFF5E5' : '#2A1800' }]}>
                <MaterialCommunityIcons
                  name={legalModal === 'privacy' ? 'shield-lock-outline' : legalModal === 'agreement' ? 'account-check-outline' : 'file-document-outline'}
                  size={22}
                  color={BRAND.primary}
                />
              </View>
              <Text style={[styles.legalTitle, { color: theme.colors.textPrimary }]}>
                {legalDocument?.title || (legalModal === 'privacy' ? 'Privacy Policy' : legalModal === 'agreement' ? 'User Agreement' : 'Terms of Use')}
              </Text>
              <TouchableOpacity onPress={() => setLegalModal(null)} style={styles.legalClose}>
                <MaterialCommunityIcons name="close" size={22} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.legalScroll} showsVerticalScrollIndicator={false}>
              {legalLoading ? (
                <ActivityIndicator color={BRAND.primary} style={{ marginVertical: 24 }} />
              ) : (
                <LegalDocumentView document={legalDocument} error={legalError} />
              )}
            </ScrollView>
            <TouchableOpacity onPress={() => setLegalModal(null)} style={[styles.legalButton, { backgroundColor: BRAND.primary }]}>
              <Text style={styles.legalButtonText}>I Understand</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: scale(24), justifyContent: 'center', maxWidth: 460, alignSelf: 'center', width: '100%' },
  logo: { width: scale(96), height: scale(96), marginBottom: scale(24), borderRadius: scale(24), alignSelf: 'center' },
  backBtn: { marginTop: scale(24), marginLeft: scale(20) },
  title: { fontSize: scale(30), fontWeight: '800', marginBottom: scale(6), letterSpacing: -0.5 },
  subtitle: { fontSize: scale(15), marginBottom: scale(32), lineHeight: scale(22) },
  form: { gap: scale(16) },
  formCard: {
    padding: scale(20),
    borderRadius: scale(20),
    borderWidth: 1,
    gap: scale(16),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 6,
  },
  inputGroup: { gap: scale(8) },
  label: { fontSize: scale(14), fontWeight: '500' },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: scale(12),
    paddingHorizontal: scale(14),
    height: scale(54),
  },
  inputIcon: { marginRight: scale(10) },
  input: { flex: 1, fontSize: scale(16), height: '100%' },
  rightIcon: { padding: scale(8) },
  errorText: { fontSize: scale(12), marginTop: scale(4) },
  forgotBtn: { alignSelf: 'flex-end' },
  forgotText: { fontSize: scale(14), fontWeight: '600' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: scale(12),
    borderRadius: scale(8),
    gap: scale(8),
  },
  errorBannerText: { fontSize: scale(14) },
  loginBtn: {
    height: scale(54),
    borderRadius: scale(14),
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: scale(8),
    shadowColor: BRAND.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  loginBtnText: { color: '#000000', fontSize: scale(16), fontWeight: '700' },
  consentWrap: { marginTop: scale(2), paddingHorizontal: scale(4) },
  consentText: { fontSize: scale(12), lineHeight: scale(18), textAlign: 'center' },
  consentLink: { fontWeight: '800', textDecorationLine: 'underline' },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: scale(20) },
  footerText: { fontSize: scale(14) },
  footerLink: { fontSize: scale(14), fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: scale(20),
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  legalCard: {
    width: '100%',
    maxHeight: '82%',
    borderRadius: scale(22),
    padding: scale(18),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 12,
  },
  legalHeader: { flexDirection: 'row', alignItems: 'center', gap: scale(10), marginBottom: scale(14) },
  legalIcon: { width: scale(42), height: scale(42), borderRadius: scale(14), alignItems: 'center', justifyContent: 'center' },
  legalTitle: { flex: 1, fontSize: scale(18), fontWeight: '800' },
  legalClose: { width: scale(36), height: scale(36), alignItems: 'center', justifyContent: 'center' },
  legalScroll: { maxHeight: scale(430) },
  legalSection: { marginBottom: scale(16) },
  legalSectionTitle: { fontSize: scale(14), fontWeight: '800', marginBottom: scale(6) },
  legalBody: { fontSize: scale(13), lineHeight: scale(20) },
  legalButton: {
    height: scale(50),
    borderRadius: scale(14),
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: scale(8),
  },
  legalButtonText: { color: '#000000', fontSize: scale(15), fontWeight: '800' },
});
