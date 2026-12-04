/**
 * Regression: Hassan / Orders production flow labels.
 */
import {
  computeProductionFlowStatus,
  productionDepartmentLabel,
} from '../src/utils/productionJobFlowStatus.js';
import { isProductionTrackingJobCompleted } from '../src/utils/productionTrackingListUi.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

const paintingActive = computeProductionFlowStatus('painting', { status: 'running', metadata: {} });
assert(paintingActive === 'In Painting', paintingActive);

const carpentryActive = computeProductionFlowStatus('carpentry', { status: 'running', metadata: {} });
assert(carpentryActive === 'In Carpentry', carpentryActive);
const upholsteryActive = computeProductionFlowStatus('upholstery', { status: 'ready', metadata: {} });
assert(upholsteryActive === 'In Upholstery', upholsteryActive);

const floor1 = computeProductionFlowStatus('painting', {
  status: 'completed',
  metadata: { finish_destination: 'floor1', floor1_credited: true },
});
assert(floor1 === 'Sent to Floor 1 for Storage', floor1);

const delivery = computeProductionFlowStatus('painting', {
  status: 'completed',
  metadata: { finish_destination: 'delivery', delivery_admin: { stage: 'awaiting_driver' } },
});
assert(delivery === 'Ready For Delivery', delivery);

const withDriver = computeProductionFlowStatus('painting', {
  status: 'completed',
  metadata: { finish_destination: 'delivery', delivery_admin: { stage: 'collected_by_driver' } },
});
assert(withDriver === 'With driver', withDriver);

const delivered = computeProductionFlowStatus('painting', {
  status: 'completed',
  metadata: { finish_destination: 'delivery', delivery_admin: { stage: 'delivery_completed' } },
});
assert(delivered === 'Delivered', delivered);

assert(productionDepartmentLabel('carpentry') === 'Carpentry', 'dept label');

assert(
  !isProductionTrackingJobCompleted({ flow_status: 'Ready For Delivery', completed_at: '2026-01-01', timer_status: 'completed' }),
  'Ready For Delivery stays on the live Jobs list',
);
assert(
  !isProductionTrackingJobCompleted({ flow_status: 'With driver', completed_at: '2026-01-01', timer_status: 'completed' }),
  'With driver stays on the live Jobs list',
);
assert(
  isProductionTrackingJobCompleted({ flow_status: 'Delivered', completed_at: '2026-01-01', timer_status: 'completed' }),
  'Delivered is completed',
);

console.log('verifyProductionJobFlowStatus: ok');
