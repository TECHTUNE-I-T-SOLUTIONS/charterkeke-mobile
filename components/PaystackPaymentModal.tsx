import React, { useState } from 'react';
import { View, Modal, TouchableOpacity, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import * as Linking from 'expo-linking';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { BRAND } from '@/utils/colors';
import { useAlert } from '@/context/AlertContext';
import { apiService } from '@/services/api';


interface PaystackPaymentModalProps {
  visible: boolean;
  authUrl: string;
  reference: string;
  amount: number;
  onSuccess: (reference: string) => void;
  onError: (error: string) => void;
  onClose: () => void;
}

export const PaystackPaymentModal: React.FC<PaystackPaymentModalProps> = ({
  visible,
  authUrl,
  reference,
  amount,
  onSuccess,
  onError,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const { showConfirm } = useAlert();

  const handleNavigationStateChange = async (navState: any) => {
    const currentUrl = navState?.url || '';
    if (
      currentUrl.includes('trxref=') ||
      currentUrl.includes('reference=') ||
      currentUrl.includes('callback') ||
      currentUrl.includes('standard.paystack.co/close')
    ) {
      try {
        await apiService.verifyDriverSettlementPayment(reference);
      } catch (e) {
        console.warn('Verification error in paystack modal:', e);
      }
      onSuccess(reference);
    }
  };

  const handleClose = () => {
    showConfirm(
      'Close Payment',
      'Are you sure you want to close this payment? Make sure you have completed the payment.',
      onClose,
      undefined,
      'Close',
      'Keep paying',
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={handleClose}
    >
      <SafeAreaView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerContent}>
            <Text style={styles.headerTitle}>Secure Payment</Text>
            <Text style={styles.headerSubtitle}>₦{amount.toLocaleString('en-US')}</Text>
          </View>
          <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
            <MaterialCommunityIcons name="close" size={24} color="#fff" />
          </TouchableOpacity>
        </View>

        {loading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator color={BRAND.primary} size="large" />
          </View>
        )}
        <WebView
          source={{ uri: authUrl }}
          style={{ flex: 1 }}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={BRAND.primary} />
            </View>
          )}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onNavigationStateChange={handleNavigationStateChange}
        />
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1a1a1a',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
    zIndex: 10,
  },
  container: {
    flex: 1,
    backgroundColor: '#1a1a1a',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#2a2a2a',
    borderBottomWidth: 1,
    borderBottomColor: '#3a3a3a',
  },
  headerContent: {
    flex: 1,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  headerSubtitle: {
    color: BRAND.primary,
    fontSize: 14,
    marginTop: 4,
  },
  closeButton: {
    padding: 8,
  },
  infoContainer: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
  },
  infoBox: {
    alignItems: 'center',
    marginBottom: 32,
  },
  infoTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 16,
    textAlign: 'center',
  },
  infoSubtitle: {
    color: BRAND.primary,
    fontSize: 14,
    marginTop: 4,
    fontWeight: '600',
  },
  infoText: {
    color: '#999',
    fontSize: 14,
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 20,
  },
  amountBox: {
    backgroundColor: '#2a2a2a',
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    borderLeftWidth: 4,
    borderLeftColor: BRAND.primary,
  },
  amountLabel: {
    color: '#999',
    fontSize: 12,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  amountValue: {
    color: BRAND.primary,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 8,
  },
  referenceLabel: {
    color: '#666',
    fontSize: 11,
    marginTop: 12,
    fontFamily: 'monospace',
  },
  payButton: {
    backgroundColor: BRAND.primary,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 24,
  },
  payButtonDisabled: {
    opacity: 0.6,
  },
  payButtonText: {
    color: '#000',
    fontSize: 16,
    fontWeight: '700',
  },
  disclaimerBox: {
    backgroundColor: 'rgba(255, 193, 7, 0.1)',
    borderRadius: 8,
    padding: 12,
    flexDirection: 'row',
    gap: 12,
  },
  disclaimerText: {
    color: '#999',
    fontSize: 12,
    flex: 1,
    lineHeight: 18,
  },
});
