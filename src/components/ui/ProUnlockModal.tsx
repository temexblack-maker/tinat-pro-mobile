import { useRouter } from 'expo-router';
import { Crown, Gift, Sparkles, Wallet, X } from 'lucide-react-native';
import { Modal, Text, View } from 'react-native';
import { SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { PRO_MONTHLY_PRICE_ETB, PRO_YEARLY_PRICE_ETB } from '@/constants/curriculum';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';

interface ProUnlockModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  reason?: string;
}

export function ProUnlockModal({
  visible,
  onClose,
  title = 'Unlock Tinat Pro',
  reason = 'Get full EUEE exam years, unlimited AI Tutor, Snap & Solve camera, and offline study packs.',
}: ProUnlockModalProps) {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const { appSettings } = useApp();
  const monthlyPrice =
    appSettings.proMonthlyPriceEtb >= PRO_MONTHLY_PRICE_ETB
      ? appSettings.proMonthlyPriceEtb
      : PRO_MONTHLY_PRICE_ETB;
  const yearlyPrice =
    appSettings.proYearlyPriceEtb > 0 ? appSettings.proYearlyPriceEtb : PRO_YEARLY_PRICE_ETB;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/60 px-5">
        <View
          style={{
            backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
            borderColor: '#D9A441',
          }}
          className="w-full max-w-md rounded-3xl border-2 p-5">
          <View className="flex-row items-start justify-between gap-3">
            <View className="flex-1 flex-row items-center gap-2.5">
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-[#0F1E36]">
                <Crown size={22} color="#D9A441" />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  {title}
                </Text>
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  Built for Ethiopian Grade 9–12 &amp; EUEE students
                </Text>
              </View>
            </View>
            <SpringPressable
              onPress={onClose}
              style={{ backgroundColor: colors.inputBg }}
              className="h-8 w-8 items-center justify-center rounded-full">
              <X size={16} color={colors.text} />
            </SpringPressable>
          </View>

          <Text
            style={{ color: colors.textSecondary }}
            className="mt-3 font-jakarta text-xs leading-5">
            {reason}
          </Text>

          <View className="mt-4 flex-row gap-2.5">
            <View
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
              }}
              className="flex-1 rounded-2xl border p-3.5">
              <Text
                style={{ color: colors.textSecondary }}
                className="font-jakarta-bold text-[10px] uppercase">
                Monthly Plan
              </Text>
              <Text style={{ color: colors.text }} className="mt-1 font-jakarta-bold text-lg">
                {monthlyPrice} ETB
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                per month
              </Text>
            </View>

            <View className="flex-1 rounded-2xl border-2 border-[#D9A441] bg-[#0F1E36] p-3.5">
              <View className="self-start rounded-full bg-[#D9A441] px-2 py-0.5">
                <Text className="font-jakarta-bold text-[9px] uppercase text-[#0F1E36]">
                  Best Value
                </Text>
              </View>
              <Text className="mt-1 font-jakarta-bold text-lg text-white">
                {yearlyPrice} ETB
              </Text>
              <Text className="font-jakarta text-[11px] text-slate-300">
                per year · save 52%
              </Text>
            </View>
          </View>

          <View
            style={{ backgroundColor: colors.inputBg }}
            className="mt-3.5 gap-1.5 rounded-2xl p-3">
            <View className="flex-row items-center gap-2">
              <Sparkles size={13} color={colors.accent} />
              <Text style={{ color: colors.text }} className="flex-1 font-jakarta-medium text-xs">
                All 2014–2018 E.C. EUEE years &amp; offline exam packs
              </Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Sparkles size={13} color={colors.accent} />
              <Text style={{ color: colors.text }} className="flex-1 font-jakarta-medium text-xs">
                Unlimited AI Tutor, Snap &amp; Solve &amp; PDF-to-Notes
              </Text>
            </View>
          </View>

          <View className="mt-4 gap-2.5">
            <SpringPressable
              onPress={() => {
                onClose();
                router.push('/billing');
              }}
              className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0F1E36]">
              <Wallet size={16} color="#D9A441" />
              <Text className="font-jakarta-bold text-sm text-[#D9A441]">
                Upgrade via Telebirr / CBE
              </Text>
            </SpringPressable>

            {appSettings.referralsEnabled ? (
              <SpringPressable
                onPress={() => {
                  onClose();
                  router.push('/invite');
                }}
                className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#059669]">
                <Gift size={15} color="#FFFFFF" />
                <Text className="font-jakarta-bold text-xs text-white">
                  Unlock Free via Invite &amp; Earn
                </Text>
              </SpringPressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}
