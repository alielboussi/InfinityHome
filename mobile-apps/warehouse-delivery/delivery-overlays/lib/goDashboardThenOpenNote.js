/**
 * After a successful submit: send the note to the Epson (or farm share),
 * then leave the signature stack. Do not defer print to Dashboard — clearing
 * pendingDeliveryNote used to cancel the print timer, so notes never printed
 * until a Sent Deliveries reprint.
 */
import { Alert } from 'react-native';
import { formatWarehouseMobileApiError } from '../shared/warehouseMobileApi';
import { outputDeliveryNote } from './deliveryNoteOutput';
import { tUi } from './productionKioskI18n';

export async function goDashboardThenOpenNote(navigation, note, { locale } = {}) {
  const pendingDeliveryNote = note && typeof note === 'object' ? { ...note } : null;
  if (pendingDeliveryNote && String(pendingDeliveryNote.deliveryNumber || '').trim()) {
    try {
      await outputDeliveryNote({ copies: 1, ...pendingDeliveryNote });
    } catch (err) {
      const loc = locale || 'en';
      Alert.alert(
        tUi('deliveryPrintTitle', loc),
        formatWarehouseMobileApiError(err, tUi('deliveryPrintFailed', loc)),
      );
    }
  }
  if (!navigation) return;
  if (typeof navigation.reset === 'function') {
    navigation.reset({
      index: 0,
      routes: [{ name: 'Dashboard' }],
    });
    return;
  }
  navigation.navigate('Dashboard');
}
