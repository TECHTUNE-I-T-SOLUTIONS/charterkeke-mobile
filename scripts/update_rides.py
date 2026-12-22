import os

path = 'app/driver/rides.tsx'
with open(path, 'r', encoding='utf-8') as f:
    text = f.read()

state_target = '  const [acceptingRideId, setAcceptingRideId] = useState<string | null>(null);'
state_replacement = '''  const [acceptingRideId, setAcceptingRideId] = useState<string | null>(null);
  const [decliningRideId, setDecliningRideId] = useState<string | null>(null);
  const [dismissedRideIds, setDismissedRideIds] = useState<string[]>([]);'''

func_target = '  const handleAcceptRide = async (ride: any) => {'
func_replacement = '''  const handleDeclineRide = async (ride: any) => {
    if (!ride?.id || decliningRideId) return;
    setDecliningRideId(ride.id);
    try {
      setDismissedRideIds((prev) => (prev.includes(ride.id) ? prev : [...prev, ride.id]));
      setRides((prev) => prev.filter((r) => r.id !== ride.id));
      await apiService.rejectRide(ride.id);
    } catch (err: any) {
      console.warn('[DRIVER_RIDES] Failed to reject ride on server:', err?.message);
    } finally {
      setDecliningRideId(null);
    }
  };

  const handleAcceptRide = async (ride: any) => {'''

declining_const_target = '    const isAccepting = acceptingRideId === item.id;'
declining_const_replacement = '''    const isAccepting = acceptingRideId === item.id;
    const isDeclining = decliningRideId === item.id;'''

old_decline = '''            <TouchableOpacity disabled={isAccepting} onPress={() => {}} style={[styles.actionBtn, { borderColor: theme.colors.border, opacity: isAccepting ? 0.55 : 1 }]}>
               <Text style={[styles.actionText, { color: theme.colors.textSecondary }]}>Decline</Text>
            </TouchableOpacity>'''

new_decline = '''            <TouchableOpacity
              disabled={isAccepting || isDeclining}
              onPress={() => handleDeclineRide(item)}
              style={[styles.actionBtn, { borderColor: theme.colors.border, opacity: (isAccepting || isDeclining) ? 0.55 : 1 }]}
            >
              {isDeclining ? (
                <View style={styles.acceptingRow}>
                  <ActivityIndicator size="small" color={theme.colors.textSecondary} />
                  <Text style={[styles.actionText, { color: theme.colors.textSecondary }]}>Declining...</Text>
                </View>
              ) : (
                <Text style={[styles.actionText, { color: theme.colors.textSecondary }]}>Decline</Text>
              )}
            </TouchableOpacity>'''

filter_target = '      const nextRides = Array.isArray(data) ? data : [];'
filter_replacement = '      const nextRides = (Array.isArray(data) ? data : []).filter((r: any) => !dismissedRideIds.includes(r.id));'

text = text.replace(state_target, state_replacement, 1)
text = text.replace(func_target, func_replacement, 1)
text = text.replace(declining_const_target, declining_const_replacement, 1)
text = text.replace(old_decline, new_decline, 1)
text = text.replace(filter_target, filter_replacement, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(text)
print('SUCCESSFULLY UPDATED rides.tsx')
