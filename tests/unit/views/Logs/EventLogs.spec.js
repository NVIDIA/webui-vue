import { describe, expect, it, vi } from 'vitest';

vi.mock('@/api/composables/useEventLog', () => ({
  useEventLog: () => ({}),
}));

import EventLogs from '@/views/Logs/EventLogs/EventLogs.vue';

const entryUri =
  '/redfish/v1/Systems/System_0/LogServices/EventLog/Entries/22';

function nestedRow(resolved) {
  return {
    '@odata': { id: entryUri },
    Id: '22',
    Resolved: resolved,
  };
}

function pageVm(overrides = {}) {
  return {
    eventLogUpdateLogStatus: vi.fn().mockResolvedValue('ok'),
    deleteLogs: vi.fn(),
    eventLogDeleteAllLogs: vi.fn().mockResolvedValue('cleared'),
    confirmDialog: vi.fn().mockResolvedValue(true),
    successToast: vi.fn(),
    errorToast: vi.fn(),
    selectedRows: [],
    allLogs: [],
    ...overrides,
  };
}

describe('EventLogs status updates', () => {
  it('patches the canonical entry URI when BTable nests @odata.id', async () => {
    const vm = pageVm();
    EventLogs.methods.changelogStatus.call(vm, nestedRow(true));
    await vi.waitFor(() => {
      expect(vm.eventLogUpdateLogStatus).toHaveBeenCalledWith({
        uri: entryUri,
        Resolved: true,
      });
    });
  });

  it('still patches a flat @odata.id', async () => {
    const vm = pageVm();
    EventLogs.methods.changelogStatus.call(vm, {
      '@odata.id': entryUri,
      Resolved: false,
    });
    await vi.waitFor(() => {
      expect(vm.eventLogUpdateLogStatus).toHaveBeenCalledWith({
        uri: entryUri,
        Resolved: false,
      });
    });
  });

  it('deletes a selected row by its nested entry URI', async () => {
    const vm = pageVm({
      selectedRows: [nestedRow(false)],
      allLogs: [{}, {}],
    });
    await EventLogs.methods.onBatchAction.call(vm, 'delete');
    expect(vm.deleteLogs).toHaveBeenCalledWith([entryUri]);
  });
});
