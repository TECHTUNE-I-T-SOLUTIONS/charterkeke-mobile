import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { apiService } from '@/services/api';
import { cacheService } from '@/services/cache';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { COLORS } from '@/utils/colors';
import { SPACING, RADIUS, TYPE } from '@/constants/design';

export default function EditProfileScreen() {
  const router = useRouter();
  const { theme, mode } = useTheme();
  const { user } = useAuth();
  const isDark = mode === 'dark';
  const colors = isDark ? COLORS.dark : COLORS.light;
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    guarantorName: '',
    guarantorPhone: '',
    guarantorAddress: '',
    emergencyContact: '',
  });
  const [hasCached, setHasCached] = useState(false);

  useEffect(() => {
    loadDriverDetails();
  }, []);

  const loadDriverDetails = async () => {
    const cached = await cacheService.get<any>('driver_profile_edit');
    if (cached) {
      setFormData(cached);
      setHasCached(true);
      setLoading(false);
    }

    await fetchDriverDetails(!cached);
  };

  const fetchDriverDetails = async (showLoader: boolean = true) => {
    try {
      if (showLoader) setLoading(true);
      const data = await apiService.getDriverDetails();
      const driverData = data.combined || data.driver || data.user || data;
      
      const nextForm = {
        firstName: driverData?.first_name || '',
        lastName: driverData?.last_name || '',
        email: driverData?.email || '',
        phone: driverData?.phone_number || '',
        guarantorName: driverData?.guarantor_name || '',
        guarantorPhone: driverData?.guarantor_phone || '',
        guarantorAddress: driverData?.guarantor_address || '',
        emergencyContact: driverData?.emergency_contact || '',
      };
      setFormData(nextForm);
      await cacheService.set('driver_profile_edit', nextForm);
    } catch (error) {
      console.error('❌ [EDIT-PROFILE] Error fetching details:', error);
      Alert.alert('Error', 'Failed to load profile details');
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';
    if (!formData.phone.trim()) newErrors.phone = 'Phone number is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) return;

    try {
      setSaving(true);
      
      const payload = {
        first_name: formData.firstName,
        last_name: formData.lastName,
        phone_number: formData.phone,
        guarantor_name: formData.guarantorName,
        guarantor_phone: formData.guarantorPhone,
        guarantor_address: formData.guarantorAddress,
        emergency_contact: formData.emergencyContact,
      };

      const response = await apiService.put('/driver/details', payload);
      
      if (response) {
        Alert.alert('Success', 'Profile updated successfully');
        router.back();
      }
    } catch (error) {
      console.error('❌ [EDIT-PROFILE] Save error:', error);
      Alert.alert('Error', 'Failed to save profile changes');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ListScreenSkeleton itemCount={4} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 100 }}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={() => router.back()}>
              <MaterialCommunityIcons name="arrow-left" size={24} color={colors.primary} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Edit Profile</Text>
            <View style={{ width: 24 }} />
          </View>

          {/* Personal Info Section */}
          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Personal Info</Text>
            
            {/* First Name */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>First Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: errors.firstName ? colors.destructive : colors.border,
                  }
                ]}
                placeholder="Enter first name"
                placeholderTextColor={colors.textSecondary}
                value={formData.firstName}
                onChangeText={(value) => handleInputChange('firstName', value)}
              />
              {errors.firstName && (
                <Text style={[styles.errorText, { color: colors.destructive }]}>{errors.firstName}</Text>
              )}
            </View>

            {/* Last Name */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Last Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: errors.lastName ? colors.destructive : colors.border,
                  }
                ]}
                placeholder="Enter last name"
                placeholderTextColor={colors.textSecondary}
                value={formData.lastName}
                onChangeText={(value) => handleInputChange('lastName', value)}
              />
              {errors.lastName && (
                <Text style={[styles.errorText, { color: colors.destructive }]}>{errors.lastName}</Text>
              )}
            </View>

            {/* Phone */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Phone Number</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: errors.phone ? colors.destructive : colors.border,
                  }
                ]}
                placeholder="Enter phone number"
                placeholderTextColor={colors.textSecondary}
                value={formData.phone}
                onChangeText={(value) => handleInputChange('phone', value)}
                keyboardType="phone-pad"
              />
              {errors.phone && (
                <Text style={[styles.errorText, { color: colors.destructive }]}>{errors.phone}</Text>
              )}
            </View>
          </View>

          {/* Guarantor Section */}
          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Guarantor Details</Text>
            
            {/* Guarantor Name */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Guarantor Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  }
                ]}
                placeholder="Enter guarantor name"
                placeholderTextColor={colors.textSecondary}
                value={formData.guarantorName}
                onChangeText={(value) => handleInputChange('guarantorName', value)}
              />
            </View>

            {/* Guarantor Phone */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Guarantor Phone</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  }
                ]}
                placeholder="Enter guarantor phone"
                placeholderTextColor={colors.textSecondary}
                value={formData.guarantorPhone}
                onChangeText={(value) => handleInputChange('guarantorPhone', value)}
                keyboardType="phone-pad"
              />
            </View>

            {/* Guarantor Address */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Guarantor Address</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                    minHeight: 72,
                    textAlignVertical: 'top',
                  }
                ]}
                placeholder="Enter guarantor address"
                placeholderTextColor={colors.textSecondary}
                value={formData.guarantorAddress}
                onChangeText={(value) => handleInputChange('guarantorAddress', value)}
                multiline
              />
            </View>
          </View>

          {/* Emergency Contact Section */}
          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Emergency Contact</Text>
            
            {/* Emergency Contact */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Emergency Contact Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  }
                ]}
                placeholder="Enter emergency contact name"
                placeholderTextColor={colors.textSecondary}
                value={formData.emergencyContact}
                onChangeText={(value) => handleInputChange('emergencyContact', value)}
              />
            </View>
          </View>

          {/* Save Button */}
          <View style={styles.buttonSection}>
            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              style={[styles.saveButton, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}
            >
              {saving ? (
                <ActivityIndicator color="white" size="small" />
              ) : (
                <>
                  <MaterialCommunityIcons name="check" size={20} color="white" />
                  <Text style={styles.saveButtonText}>Save Changes</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
  },
  section: {
    marginHorizontal: 18,
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  readOnlyField: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  readOnlyText: {
    fontSize: 14,
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
  },
  buttonSection: {
    paddingHorizontal: 18,
    marginTop: 24,
    marginBottom: 16,
  },
  saveButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: RADIUS.button,
    gap: 8,
  },
  saveButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
});
