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

  it('does not update status when the row has no entry URI', () => {
    const vm = pageVm();
    EventLogs.methods.changelogStatus.call(vm, { Resolved: true });
    expect(vm.eventLogUpdateLogStatus).not.toHaveBeenCalled();
    expect(vm.errorToast).toHaveBeenCalledWith(
      'Error updating log status.',
    );
  });

  it('deletes only selected rows that have an entry URI', async () => {
    const vm = pageVm({
      selectedRows: [nestedRow(false), { Resolved: false }],
      allLogs: [{}, {}, {}],
    });
    await EventLogs.methods.onBatchAction.call(vm, 'delete');
    expect(vm.deleteLogs).toHaveBeenCalledWith([entryUri]);
    expect(vm.errorToast).toHaveBeenCalled();
    expect(vm.eventLogDeleteAllLogs).not.toHaveBeenCalled();
  });

  it('clears every log when the full table is selected', async () => {
    const rows = [nestedRow(false), { Resolved: false }];
    const vm = pageVm({
      selectedRows: rows,
      allLogs: rows,
    });
    await EventLogs.methods.onBatchAction.call(vm, 'delete');
    expect(vm.eventLogDeleteAllLogs).toHaveBeenCalled();
    expect(vm.deleteLogs).not.toHaveBeenCalled();
  });
});
