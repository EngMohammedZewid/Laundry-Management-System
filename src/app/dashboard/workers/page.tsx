'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { useEffect, useState } from 'react';
import { formatCurrency, formatDate } from '@/lib/utils';

interface Worker {
  id: number;
  name: string;
  phone: string | null;
  role: string | null;
  hourlyRate: string | null;
  monthlyWage: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt?: string;
}

interface AttendanceEntry {
  id: number;
  workerId: number;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  hoursWorked: string | null;
  notes: string | null;
}

interface PayrollEntry {
  id: number;
  workerId: number;
  transactionType: string;
  amount: string;
  description: string | null;
  transactionDate: string;
}

export default function WorkersPage() {
  const { t, locale } = useLocale();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [selectedWorker, setSelectedWorker] = useState<Worker | null>(null);
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [payroll, setPayroll] = useState<PayrollEntry[]>([]);
  const [allPayroll, setAllPayroll] = useState<PayrollEntry[]>([]);
  const [attendanceForm, setAttendanceForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    checkIn: '',
    checkOut: '',
    notes: '',
  });
  const [payrollForm, setPayrollForm] = useState({
    transactionType: 'wage',
    amount: '',
    description: '',
    transactionDate: new Date().toISOString().slice(0, 10),
  });
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [isActivityLoading, setIsActivityLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    role: '',
    hourlyRate: '',
    monthlyWage: '',
    notes: '',
    isActive: true,
  });

  useEffect(() => {
    fetchWorkers();
  }, []);

  const fetchWorkers = async () => {
    try {
      const url = searchTerm ? `/api/workers?search=${encodeURIComponent(searchTerm)}` : '/api/workers';
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        setWorkers(data);
      }

      const payrollResponse = await fetch('/api/workers/payroll');
      if (payrollResponse.ok) {
        const payrollData = await payrollResponse.json();
        setAllPayroll(payrollData);
      }
    } catch (error) {
      console.error('Failed to fetch workers:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadWorkerActivity = async (worker: Worker) => {
    setSelectedWorker(worker);
    setIsActivityLoading(true);

    try {
      const [attendanceResponse, payrollResponse] = await Promise.all([
        fetch(`/api/workers/attendance?workerId=${worker.id}`),
        fetch(`/api/workers/payroll?workerId=${worker.id}`),
      ]);

      if (attendanceResponse.ok) {
        setAttendance(await attendanceResponse.json());
      }

      if (payrollResponse.ok) {
        setPayroll(await payrollResponse.json());
      }
    } catch (error) {
      console.error('Failed to load worker activity:', error);
    } finally {
      setIsActivityLoading(false);
    }
  };

  const monthStart = selectedMonth ? new Date(`${selectedMonth}-01T00:00:00`) : new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const filteredPayrollForMonth = allPayroll.filter((entry) => {
    const entryDate = new Date(entry.transactionDate);
    return entryDate.getFullYear() === monthStart.getFullYear() && entryDate.getMonth() === monthStart.getMonth();
  });

  const workerPayrollSummaries = workers.map((worker) => {
    const workerEntries = filteredPayrollForMonth.filter((entry) => entry.workerId === worker.id);

    const totals = workerEntries.reduce(
      (acc, entry) => {
        const amount = Number(entry.amount || 0);
        if (entry.transactionType === 'wage') acc.wage += amount;
        if (entry.transactionType === 'advance') acc.advance += amount;
        if (entry.transactionType === 'deduction') acc.deduction += amount;
        if (entry.transactionType === 'bonus') acc.bonus += amount;
        return acc;
      },
      { wage: 0, advance: 0, deduction: 0, bonus: 0 }
    );

    return {
      worker,
      ...totals,
      net: totals.wage + totals.bonus - totals.advance - totals.deduction,
      totalEntries: workerEntries.length,
    };
  });

  const overallPayrollTotals = workerPayrollSummaries.reduce(
    (acc, item) => {
      acc.wage += item.wage;
      acc.advance += item.advance;
      acc.deduction += item.deduction;
      acc.bonus += item.bonus;
      acc.net += item.net;
      return acc;
    },
    { wage: 0, advance: 0, deduction: 0, bonus: 0, net: 0 }
  );

  const exportPayrollReport = () => {
    const rows = [
      ['Worker', 'Type', 'Amount', 'Date', 'Description'],
      ...filteredPayrollForMonth.map((entry) => {
        const worker = workers.find((item) => item.id === entry.workerId)?.name || `Worker #${entry.workerId}`;
        return [worker, entry.transactionType, entry.amount, entry.transactionDate, entry.description || ''];
      }),
    ];

    const csv = rows
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payroll-report-${selectedMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    fetchWorkers();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const url = editingWorker ? `/api/workers/${editingWorker.id}` : '/api/workers';
      const method = editingWorker ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (response.ok) {
        setShowModal(false);
        setEditingWorker(null);
        setFormData({
          name: '',
          phone: '',
          role: '',
          hourlyRate: '',
          monthlyWage: '',
          notes: '',
          isActive: true,
        });
        fetchWorkers();
      }
    } catch (error) {
      console.error('Failed to save worker:', error);
    }
  };

  const handleEdit = (worker: Worker) => {
    setEditingWorker(worker);
    setFormData({
      name: worker.name,
      phone: worker.phone || '',
      role: worker.role || '',
      hourlyRate: worker.hourlyRate || '',
      monthlyWage: worker.monthlyWage || '',
      notes: worker.notes || '',
      isActive: worker.isActive,
    });
    setShowModal(true);
  };

  const handleDelete = async (id: number) => {
    if (!confirm(t('common.confirm'))) return;

    try {
      const response = await fetch(`/api/workers/${id}`, { method: 'DELETE' });
      if (response.ok) {
        fetchWorkers();
      }
    } catch (error) {
      console.error('Failed to delete worker:', error);
    }
  };

  const handleAttendanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorker) return;

    try {
      const response = await fetch('/api/workers/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workerId: selectedWorker.id,
          ...attendanceForm,
        }),
      });

      if (response.ok) {
        setAttendanceForm({
          date: new Date().toISOString().slice(0, 10),
          checkIn: '',
          checkOut: '',
          notes: '',
        });
        loadWorkerActivity(selectedWorker);
      }
    } catch (error) {
      console.error('Failed to save attendance:', error);
    }
  };

  const handlePayrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorker) return;

    try {
      const response = await fetch('/api/workers/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workerId: selectedWorker.id,
          ...payrollForm,
        }),
      });

      if (response.ok) {
        setPayrollForm({
          transactionType: 'wage',
          amount: '',
          description: '',
          transactionDate: new Date().toISOString().slice(0, 10),
        });
        loadWorkerActivity(selectedWorker);
      }
    } catch (error) {
      console.error('Failed to save payroll:', error);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex justify-between items-center gap-4">
          <h1 className="text-2xl font-bold text-gray-800">{t('workers.title')}</h1>
          <button
            onClick={() => {
              setEditingWorker(null);
              setFormData({
                name: '',
                phone: '',
                role: '',
                hourlyRate: '',
                monthlyWage: '',
                notes: '',
                isActive: true,
              });
              setShowModal(true);
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
          >
            + {t('workers.addWorker')}
          </button>
        </div>

        <div className="bg-white rounded-lg shadow-sm p-4">
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('common.search')}
              className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
            />
            <button type="submit" className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors">
              {t('common.search')}
            </button>
          </form>
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-4">
            <h2 className="text-xl font-semibold text-gray-800">{t('workers.payrollSummary')}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value || new Date().toISOString().slice(0, 7))}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              />
              <button
                type="button"
                onClick={exportPayrollReport}
                className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-white hover:bg-slate-700"
              >
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg bg-gray-200 px-3 py-2 text-sm text-gray-800 hover:bg-gray-300"
              >
                Print Report
              </button>
            </div>
          </div>
          <div className="mb-4 text-sm text-gray-500">
            {monthStart.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm text-blue-700">{t('workers.payrollTotalWages')}</p>
              <p className="mt-2 text-xl font-bold text-blue-900">{formatCurrency(overallPayrollTotals.wage, locale)}</p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm text-amber-700">{t('workers.payrollAdvances')}</p>
              <p className="mt-2 text-xl font-bold text-amber-900">{formatCurrency(overallPayrollTotals.advance, locale)}</p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
              <p className="text-sm text-rose-700">{t('workers.payrollDeductions')}</p>
              <p className="mt-2 text-xl font-bold text-rose-900">{formatCurrency(overallPayrollTotals.deduction, locale)}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm text-emerald-700">{t('workers.payrollBonus')}</p>
              <p className="mt-2 text-xl font-bold text-emerald-900">{formatCurrency(overallPayrollTotals.bonus, locale)}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-100 p-4">
              <p className="text-sm text-slate-700">{t('workers.payrollNetPay')}</p>
              <p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(overallPayrollTotals.net, locale)}</p>
            </div>
          </div>

          <div className="mt-6 overflow-hidden rounded-lg border border-gray-200">
            <table className="min-w-full divide-y divide-gray-200 text-left">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableWorker')}</th>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableWages')}</th>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableAdvances')}</th>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableDeductions')}</th>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableBonus')}</th>
                  <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t('workers.payrollTableNet')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {workerPayrollSummaries.map(({ worker, wage, advance, deduction, bonus, net, totalEntries }) => (
                  <tr key={worker.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800">{worker.name}</div>
                      <div className="text-xs text-gray-500">{totalEntries} entries</div>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{formatCurrency(wage, locale)}</td>
                    <td className="px-4 py-3 text-gray-700">{formatCurrency(advance, locale)}</td>
                    <td className="px-4 py-3 text-gray-700">{formatCurrency(deduction, locale)}</td>
                    <td className="px-4 py-3 text-gray-700">{formatCurrency(bonus, locale)}</td>
                    <td className="px-4 py-3 font-semibold text-gray-900">{formatCurrency(net, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm overflow-hidden">
          {isLoading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <p className="mt-2 text-gray-600">{t('common.loading')}</p>
            </div>
          ) : workers.length === 0 ? (
            <div className="text-center py-12 text-gray-500">No workers found</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-6">
              {workers.map((worker) => (
                <div key={worker.id} className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <h3 className="font-semibold text-gray-800">{worker.name}</h3>
                      <p className="text-sm text-gray-600">{worker.role || 'General Worker'}</p>
                    </div>
                    <span className={`px-2 py-1 text-xs rounded ${worker.isActive ? 'bg-green-100 text-green-800' : 'bg-gray-200 text-gray-700'}`}>
                      {worker.isActive ? t('workers.isActive') : 'Inactive'}
                    </span>
                  </div>
                  <div className="space-y-1 text-sm text-gray-600">
                    <p>📞 {worker.phone || '-'}</p>
                    <p>💵 {formatCurrency(worker.monthlyWage ?? '0.00', locale)}/month</p>
                    <p>⏱️ {formatCurrency(worker.hourlyRate ?? '0.00', locale)}/hour</p>
                    {worker.notes && <p className="text-xs text-gray-500">📝 {worker.notes}</p>}
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleEdit(worker)}
                      className="px-3 py-2 text-sm bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"
                    >
                      {t('common.edit')}
                    </button>
                    <button
                      onClick={() => handleDelete(worker.id)}
                      className="px-3 py-2 text-sm bg-red-50 text-red-700 rounded-lg hover:bg-red-100"
                    >
                      {t('common.delete')}
                    </button>
                    <button
                      onClick={() => loadWorkerActivity(worker)}
                      className="col-span-2 px-3 py-2 text-sm bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100"
                    >
                      Attendance & Payroll
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedWorker && (
        <div className="mt-6 bg-white rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-800">{selectedWorker.name}</h2>
              <p className="text-sm text-gray-500">{selectedWorker.role || 'General Worker'}</p>
            </div>
            <button
              onClick={() => setSelectedWorker(null)}
              className="px-3 py-2 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
            >
              Close
            </button>
          </div>

          {isActivityLoading ? (
            <div className="text-center py-6 text-gray-500">Loading activity...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-lg border border-gray-200 p-4">
                <h3 className="mb-3 text-lg font-semibold text-gray-800">Attendance</h3>
                <form onSubmit={handleAttendanceSubmit} className="space-y-3 mb-4">
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="date"
                      value={attendanceForm.date}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, date: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <div />
                    <input
                      type="time"
                      value={attendanceForm.checkIn}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, checkIn: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <input
                      type="time"
                      value={attendanceForm.checkOut}
                      onChange={(e) => setAttendanceForm({ ...attendanceForm, checkOut: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <textarea
                    value={attendanceForm.notes}
                    onChange={(e) => setAttendanceForm({ ...attendanceForm, notes: e.target.value })}
                    rows={2}
                    placeholder="Notes"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
                  >
                    Save attendance
                  </button>
                </form>

                <div className="space-y-2">
                  {attendance.length === 0 ? (
                    <p className="text-sm text-gray-500">No attendance entries yet.</p>
                  ) : (
                    attendance.map((entry) => (
                      <div key={entry.id} className="rounded border border-gray-200 p-3 text-sm text-gray-700">
                        <div className="flex justify-between font-medium">
                          <span>{formatDate(entry.date, locale)}</span>
                          <span>{entry.hoursWorked ? `${entry.hoursWorked}h` : '—'}</span>
                        </div>
                        <div className="mt-1 text-gray-600">
                          In: {entry.checkIn ? new Date(entry.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }) : '—'}
                        </div>
                        <div className="text-gray-600">
                          Out: {entry.checkOut ? new Date(entry.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }) : '—'}
                        </div>
                        {entry.notes && <div className="mt-1 text-gray-500">{entry.notes}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-gray-200 p-4">
                <h3 className="mb-3 text-lg font-semibold text-gray-800">Payroll</h3>
                <form onSubmit={handlePayrollSubmit} className="space-y-3 mb-4">
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={payrollForm.transactionType}
                      onChange={(e) => setPayrollForm({ ...payrollForm, transactionType: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value="wage">Wage</option>
                      <option value="advance">Advance</option>
                      <option value="deduction">Deduction</option>
                      <option value="bonus">Bonus</option>
                    </select>
                    <input
                      type="date"
                      value={payrollForm.transactionDate}
                      onChange={(e) => setPayrollForm({ ...payrollForm, transactionDate: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={payrollForm.amount}
                    onChange={(e) => setPayrollForm({ ...payrollForm, amount: e.target.value })}
                    placeholder="Amount"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <textarea
                    value={payrollForm.description}
                    onChange={(e) => setPayrollForm({ ...payrollForm, description: e.target.value })}
                    rows={2}
                    placeholder="Description"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                  >
                    Save payroll entry
                  </button>
                </form>

                <div className="space-y-2">
                  {payroll.length === 0 ? (
                    <p className="text-sm text-gray-500">No payroll transactions yet.</p>
                  ) : (
                    payroll.map((entry) => (
                      <div key={entry.id} className="rounded border border-gray-200 p-3 text-sm text-gray-700">
                        <div className="flex justify-between font-medium">
                          <span className="capitalize">{entry.transactionType}</span>
                          <span>{formatCurrency(entry.amount, locale)}</span>
                        </div>
                        <div className="mt-1 text-gray-600">{formatDate(entry.transactionDate, locale)}</div>
                        {entry.description && <div className="mt-1 text-gray-500">{entry.description}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">
              {editingWorker ? t('workers.editWorker') : t('workers.addWorker')}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('workers.name')} *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('workers.phone')}</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('workers.role')}</label>
                <input
                  type="text"
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                  placeholder="Washer, Ironer, Driver"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('workers.hourlyRate')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.hourlyRate}
                    onChange={(e) => setFormData({ ...formData, hourlyRate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('workers.monthlyWage')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.monthlyWage}
                    onChange={(e) => setFormData({ ...formData, monthlyWage: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                />
                {t('workers.isActive')}
              </label>
              <div className="flex gap-2 pt-4">
                <button type="submit" className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors">
                  {t('common.save')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg transition-colors"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
