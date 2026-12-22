import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  Alert,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { apiService } from '@/services/api';
import { COLORS } from '@/utils/colors';
import { isValidPhone, normalizeNigerianPhone } from '@/utils/validation';
import { EditProfileSkeleton } from '@/components/EditProfileSkeleton';
import { SPACING, RADIUS, TYPE } from '@/constants/design';

interface ProfileData {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  role?: string;
  status?: string;
  profile_complete?: boolean;
  created_at?: string;
  updated_at?: string;
  emergency_contact?: string;
  emergency_phone?: string;
  profile_picture_url?: string;
}

export default function EditProfileScreen() {
  const router = useRouter();
  const { theme, mode } = useTheme();
  const isDark = mode === 'dark';
  const colors = isDark ? COLORS.dark : COLORS.light;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [editMode, setEditMode] = useState(false);

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    profileImage: '',
    role: '',
    status: '',
    emergencyContact: '',
    emergencyPhone: '',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const screenLaunchedOnce = useRef(false);

  useFocusEffect(
    React.useCallback(() => {
      if (!screenLaunchedOnce.current) {
        screenLaunchedOnce.current = true;
        fetchProfileData();
      }
    }, [])
  );

  const fetchProfileData = async () => {
    try {
      setLoading(true);
      console.log('📤 [EDIT-PROFILE] Fetching profile data...');
      
      const profileRes = await apiService.get('/user/details');
      console.log('✅ [EDIT-PROFILE] Profile fetched:', profileRes);
      
      const user = (profileRes as any)?.user || profileRes;
      setFormData({
        firstName: user.first_name || '',
        lastName: user.last_name || '',
        email: user.email || '',
        phone: user.phone_number || '',
        profileImage: user.profile_picture_url || `https://avatar.vercel.sh/${user.first_name}?size=100`,
        role: user.role || '',
        status: user.status || '',
        emergencyContact: user.emergency_contact || '',
        emergencyPhone: user.emergency_phone || '',
      });
    } catch (error) {
      console.error('❌ [EDIT-PROFILE] Error fetching profile:', error);
      Alert.alert('Error', 'Could not load profile data');
    } finally {
      setLoading(false);
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';
    if (!isValidPhone(formData.phone)) newErrors.phone = 'Invalid phone number';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const uploadProfileImage = async () => {
    try {
      setUploadingImage(true);

      // Request permissions
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert('Permission', 'Permission to access media library is required');
        return;
      }

      // Pick image
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled) {
        setUploadingImage(false);
        return;
      }

      const uri = result.assets[0].uri;
      const filename = uri.split('/').pop() || 'profile.jpg';
      const mimeType = 'image/jpeg';

      // Create FormData
      const formDataObj = new FormData();
      formDataObj.append('profilePicture', {
        uri,
        name: filename,
        type: mimeType,
      } as any);

      console.log('📤 Uploading profile image...');

      // Upload image via authenticated API service
      const uploadData: any = await apiService.post('/user/profile/avatar', formDataObj, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      console.log('✅ Image uploaded:', uploadData);

      // Update form data with new image URL
      setFormData(prev => ({
        ...prev,
        profileImage: uploadData?.user?.profile_picture_url || uploadData.publicUrl || uploadData.url,
      }));

      Alert.alert('Success', 'Profile picture updated successfully!');
    } catch (error) {
      console.error('❌ Image upload error:', error);
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to upload image');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async () => {
    if (!validateForm()) return;

    const normalizedPhone = normalizeNigerianPhone(formData.phone);
    if (!normalizedPhone) {
      setErrors((prev) => ({ ...prev, phone: 'Invalid phone number' }));
      return;
    }

    setSaving(true);
    try {
      console.log('📤 [EDIT-PROFILE] Saving profile...');
      
      await apiService.put('/user/details', {
        firstName: formData.firstName,
        lastName: formData.lastName,
        phone: normalizedPhone,
      });

      setFormData((prev) => ({ ...prev, phone: normalizedPhone }));

      console.log('✅ [EDIT-PROFILE] Profile saved');
      Alert.alert('Success', 'Profile updated successfully!');
      setEditMode(false);
    } catch (error) {
      console.error('❌ [EDIT-PROFILE] Error saving profile:', error);
      Alert.alert('Error', 'Failed to save profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={() => router.back()}>
            <MaterialCommunityIcons name="arrow-left" size={24} color={colors.primary} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Edit Profile</Text>
          <View style={{ width: 24 }} />
        </View>
        <EditProfileSkeleton />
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

          {/* Profile Picture */}
          <View style={{ alignItems: 'center', paddingVertical: 20 }}>
            <TouchableOpacity 
              onPress={uploadProfileImage}
              style={styles.profileImageContainer}
              disabled={uploadingImage}
            >
              <Image
                source={{ uri: formData.profileImage }}
                style={styles.profileImage}
              />
              {uploadingImage ? (
                <View style={[styles.uploadOverlay, { backgroundColor: 'rgba(0, 0, 0, 0.6)' }]}>
                  <ActivityIndicator color="white" size="large" />
                </View>
              ) : (
                <View style={[styles.cameraOverlay, { backgroundColor: 'rgba(0, 0, 0, 0.4)' }]}>
                  <MaterialCommunityIcons name="camera" size={20} color="white" />
                </View>
              )}
            </TouchableOpacity>
            <Text style={[styles.profileImageLabel, { color: colors.textSecondary }]}>
              Tap to change photo
            </Text>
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

            {/* Status (Read-only) */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Status</Text>
              <View style={[styles.readOnlyField, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
                <Text style={[styles.readOnlyText, { color: colors.textSecondary }]}>{formData.status || 'Active'}</Text>
                <MaterialCommunityIcons name="lock" size={16} color={colors.textSecondary} />
              </View>
            </View>
          </View>

          {/* Contact Info Section */}
          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Contact Info</Text>
            
            {/* Email (Read-only) */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Email</Text>
              <View style={[styles.readOnlyField, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
                <Text style={[styles.readOnlyText, { color: colors.textSecondary }]}>{formData.email}</Text>
                <MaterialCommunityIcons name="lock" size={16} color={colors.textSecondary} />
              </View>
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

            {/* Emergency Contact */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Emergency Contact</Text>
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

            {/* Emergency Phone */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Emergency Phone</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  }
                ]}
                placeholder="Enter emergency phone number"
                placeholderTextColor={colors.textSecondary}
                value={formData.emergencyPhone}
                onChangeText={(value) => handleInputChange('emergencyPhone', value)}
                keyboardType="phone-pad"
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
  profileImageContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    overflow: 'hidden',
    position: 'relative',
  },
  profileImage: {
    width: 100,
    height: 100,
    borderRadius: 50,
  },
  cameraOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomLeftRadius: 50,
    borderBottomRightRadius: 50,
  },
  uploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 50,
  },
  profileImageLabel: {
    fontSize: 12,
    marginTop: 10,
    fontWeight: '500',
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
