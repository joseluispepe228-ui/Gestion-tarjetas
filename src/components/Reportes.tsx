import React, { useState, useMemo } from 'react';
import { CreditCard, Responsible, Purchase, MonthlyStatement, AdminFeeAllocation } from '../types';
import {
  formatCurrency,
  formatMonthYear,
  getCurrentMonthStr,
  getInstallmentForMonth,
  getResponsibleMonthlyAdminFee,
} from '../lib/utils';
import {
  generateExcelReport,
  generatePDFReport,
  ReportItem,
  ResponsibleReportSummary,
} from '../lib/exportUtils';
import {
  BarChart3,
  Calendar,
  FileSpreadsheet,
  FileText,
  User,
  CreditCard as CardIcon,
  Users,
  Info,
} from 'lucide-react';

interface ReportesProps {
  cards: CreditCard[];
  responsibles: Responsible[];
  purchases: Purchase[];
  statements: MonthlyStatement[];
  adminFees: AdminFeeAllocation[];
}

export const Reportes: React.FC<ReportesProps> = ({
  cards,
  responsibles,
  purchases,
  statements,
  adminFees,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthStr());
  const [selectedRespId, setSelectedRespId] = useState<string>('all');
  const [selectedCardId, setSelectedCardId] = useState<string>('all');

  const isAllCards = selectedCardId === 'all';

  // Build purchase rows WITHOUT distributing admin fees purchase-by-purchase
  const reportItems: ReportItem[] = useMemo(() => {
    const items: ReportItem[] = [];
    purchases.forEach((p) => {
      if (selectedCardId !== 'all' && p.cardId !== selectedCardId) return;
      if (selectedRespId !== 'all' && p.responsibleId !== selectedRespId) return;

      const inst = getInstallmentForMonth(p, selectedMonth);
      if (inst) {
        const cardObj = cards.find((c) => c.id === p.cardId);
        const respObj = responsibles.find((r) => r.id === p.responsibleId);

        items.push({
          id: `${p.id}_${selectedMonth}`,
          purchaseDescription: p.description,
          cardName: cardObj ? cardObj.name : p.cardId,
          installmentString: inst.installmentString,
          purchaseDate: p.purchaseDate,
          installmentBaseAmount: inst.installmentAmount,
          percentageToPay: p.percentageToPay ?? 100,
          installmentEffectiveAmount: inst.effectiveAmountToPay,
          responsibleName: respObj ? respObj.name : 'Desconocido',
        });
      }
    });
    return items;
  }, [purchases, cards, responsibles, selectedMonth, selectedCardId, selectedRespId]);

  // Calculate general monthly admin fees per responsible (only applied when viewing all cards)
  const getAdminFeeForResponsibleAndFilter = (respId: string): number => {
    if (isAllCards) {
      return getResponsibleMonthlyAdminFee(adminFees, selectedMonth, respId).amount;
    }
    // If filtering by a specific card, only show legacy per-card value if no general fee exists for this month/responsible
    const resolved = getResponsibleMonthlyAdminFee(adminFees, selectedMonth, respId);
    if (resolved.isGeneral) return 0;
    const legacyCardRecord = adminFees.find(
      (a) =>
        a.month === selectedMonth &&
        a.responsibleId === respId &&
        a.cardId === selectedCardId
    );
    return legacyCardRecord ? Number(legacyCardRecord.allocatedAmount) || 0 : 0;
  };

  // Summary by responsible (all purchases across cards + general admin fee)
  const responsibleSummaries: ResponsibleReportSummary[] = useMemo(() => {
    const targetResps =
      selectedRespId === 'all'
        ? responsibles
        : responsibles.filter((r) => r.id === selectedRespId);

    return targetResps
      .map((r) => {
        const rPurchases = purchases.filter((p) => {
          if (p.responsibleId !== r.id) return false;
          if (selectedCardId !== 'all' && p.cardId !== selectedCardId) return false;
          return Boolean(getInstallmentForMonth(p, selectedMonth));
        });
        const purchasesSum = rPurchases.reduce((sum, p) => {
          const inst = getInstallmentForMonth(p, selectedMonth);
          return sum + (inst ? inst.effectiveAmountToPay : 0);
        }, 0);
        const adminFee = getAdminFeeForResponsibleAndFilter(r.id);

        return {
          responsibleId: r.id,
          responsibleName: r.name,
          purchasesSum,
          adminFee,
          totalToPay: purchasesSum + adminFee,
          purchasesCount: rPurchases.length,
        };
      })
      .filter((rs) => rs.purchasesCount > 0 || rs.adminFee > 0);
  }, [responsibles, purchases, adminFees, selectedMonth, selectedCardId, selectedRespId]);

  // Calculate final totals
  const totalInstallmentsSum = reportItems.reduce((s, i) => s + i.installmentEffectiveAmount, 0);
  const totalAdminFeesSum =
    selectedRespId === 'all'
      ? responsibles.reduce((sum, r) => sum + getAdminFeeForResponsibleAndFilter(r.id), 0)
      : getAdminFeeForResponsibleAndFilter(selectedRespId);
  const grandTotalSum = totalInstallmentsSum + totalAdminFeesSum;

  const selectedRespObj = responsibles.find((r) => r.id === selectedRespId);
  const selectedCardObj = cards.find((c) => c.id === selectedCardId);
  const hasAnyContent = reportItems.length > 0 || totalAdminFeesSum > 0;

  const selectedCardHasGeneralOverride =
    !isAllCards &&
    (selectedRespId === 'all'
      ? responsibles.some((r) => getResponsibleMonthlyAdminFee(adminFees, selectedMonth, r.id).isGeneral)
      : getResponsibleMonthlyAdminFee(adminFees, selectedMonth, selectedRespId).isGeneral);

  const handleExportPDF = () => {
    generatePDFReport({
      month: selectedMonth,
      responsible: selectedRespObj,
      card: selectedCardObj,
      items: reportItems,
      totalInstallments: totalInstallmentsSum,
      totalAdminFees: totalAdminFeesSum,
      grandTotal: grandTotalSum,
      responsibleSummaries,
    });
  };

  const handleExportExcel = () => {
    generateExcelReport({
      month: selectedMonth,
      responsible: selectedRespObj,
      card: selectedCardObj,
      items: reportItems,
      totalInstallments: totalInstallmentsSum,
      totalAdminFees: totalAdminFeesSum,
      grandTotal: grandTotalSum,
      responsibleSummaries,
      cards,
      responsibles,
      purchases,
      statements,
      adminFees,
    });
  };

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-sm mb-1">
            <BarChart3 className="w-4 h-4" />
            <span>Módulo 5: Reportes y Cobros</span>
          </div>
          <h2 className="text-xl font-bold text-slate-800">Reporte de Gastos y Cobro</h2>
          <p className="text-sm text-slate-500">
            Revisa el detalle de compras de todas las tarjetas y el gasto administrativo general sumado al final.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportPDF}
            disabled={!hasAnyContent}
            className="flex items-center gap-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-xl shadow-sm transition-colors text-sm cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Descargar PDF</span>
          </button>
          <button
            onClick={handleExportExcel}
            disabled={!hasAnyContent}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-xl shadow-sm transition-colors text-sm cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Descargar Excel</span>
          </button>
        </div>
      </div>

      {/* Filter Control Bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Filter Month */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
            Mes que Corresponde Pagar
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>

        {/* Filter Responsible */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-indigo-600" />
            Responsable de la Compra
          </label>
          <select
            value={selectedRespId}
            onChange={(e) => setSelectedRespId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
          >
            <option value="all">-- Todos los Responsables --</option>
            {responsibles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        {/* Filter Card */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <CardIcon className="w-3.5 h-3.5 text-indigo-600" />
            Tarjeta
          </label>
          <select
            value={selectedCardId}
            onChange={(e) => setSelectedCardId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
          >
            <option value="all">-- Todas las Tarjetas --</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Info banner when filtering a single card while general admin fees are used */}
      {selectedCardHasGeneralOverride && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-800 text-xs">
          <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <span>
            Los gastos administrativos de {formatMonthYear(selectedMonth)} están ingresados de forma general por responsable. Selecciona <strong>-- Todas las Tarjetas --</strong> para ver el gasto administrativo y el total general a pagar.
          </span>
        </div>
      )}

      {/* Summary KPI Panel */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-400 uppercase">
            {isAllCards ? 'Suma Compras (Todas las Tarjetas)' : `Suma Compras (${selectedCardObj?.name || ''})`}
          </div>
          <div className="text-2xl font-bold text-slate-800 mt-1">{formatCurrency(totalInstallmentsSum)}</div>
          <div className="text-xs text-slate-400 mt-0.5">Suma de cuotas del período</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-400 uppercase">Gastos Administrativos</div>
          <div className="text-2xl font-bold text-amber-600 mt-1">{formatCurrency(totalAdminFeesSum)}</div>
          <div className="text-xs text-slate-400 mt-0.5">
            {isAllCards ? 'Monto general ingresado en Módulo 3' : 'Aplica al total de todas las tarjetas'}
          </div>
        </div>

        <div className="bg-indigo-600 text-white p-5 rounded-2xl shadow-sm">
          <div className="text-xs font-medium text-indigo-200 uppercase">
            TOTAL A PAGAR EN {formatMonthYear(selectedMonth).toUpperCase()}
          </div>
          <div className="text-2xl font-extrabold mt-1">{formatCurrency(grandTotalSum)}</div>
          <div className="text-xs text-indigo-200 mt-0.5">
            {selectedRespObj ? `Monto total a transferir por ${selectedRespObj.name}` : 'Monto total general a cobrar'}
          </div>
        </div>
      </div>

      {/* Detailed Table (purchases listed cleanly, admin fee summed below!) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
          <h3 className="font-bold text-slate-800 text-sm">
            Detalle de Compras a Pagar ({formatMonthYear(selectedMonth)})
          </h3>
          <span className="text-xs text-slate-500 font-medium">
            {reportItems.length} {reportItems.length === 1 ? 'compra' : 'compras'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Responsable</th>
                <th className="py-3.5 px-4">Tarjeta</th>
                <th className="py-3.5 px-4">Detalle de Compra</th>
                <th className="py-3.5 px-4 text-center">N° Cuota</th>
                <th className="py-3.5 px-4 text-center">% Pagar</th>
                <th className="py-3.5 px-4 text-right">Valor Cuota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {reportItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400 text-sm">
                    {totalAdminFeesSum > 0
                      ? 'Sin cuotas de compras para este mes. Revisa el gasto administrativo en el resumen inferior.'
                      : 'No hay cuotas a cobrar con los filtros seleccionados para este mes.'}
                  </td>
                </tr>
              ) : (
                reportItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-800">{item.responsibleName}</td>
                    <td className="py-3.5 px-4 font-medium text-xs text-slate-600">{item.cardName}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-800">{item.purchaseDescription}</div>
                      <div className="text-[11px] text-slate-400">Fecha: {item.purchaseDate}</div>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-block bg-slate-100 text-slate-800 font-bold px-2 py-0.5 rounded text-xs">
                        {item.installmentString}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs font-semibold text-indigo-600">
                      {item.percentageToPay}%
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-slate-800">
                      {formatCurrency(item.installmentEffectiveAmount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {hasAnyContent && (
              <tfoot className="bg-slate-50 border-t-2 border-slate-200 text-sm">
                <tr>
                  <td colSpan={5} className="py-3 px-4 text-right font-semibold text-slate-600 text-xs uppercase tracking-wide">
                    {isAllCards
                      ? 'Suma Compras (Todas las tarjetas):'
                      : `Suma Compras (${selectedCardObj?.name || ''}):`}
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-slate-800">
                    {formatCurrency(totalInstallmentsSum)}
                  </td>
                </tr>
                <tr className="border-t border-slate-200/70">
                  <td colSpan={5} className="py-3 px-4 text-right font-semibold text-amber-700 text-xs uppercase tracking-wide">
                    Gastos Administrativos:
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-amber-700">
                    {formatCurrency(totalAdminFeesSum)}
                  </td>
                </tr>
                <tr className="border-t-2 border-indigo-200 bg-indigo-50/70">
                  <td colSpan={5} className="py-3.5 px-4 text-right font-extrabold text-indigo-900 text-xs uppercase tracking-wide">
                    Total a Pagar:
                  </td>
                  <td className="py-3.5 px-4 text-right font-extrabold text-indigo-700 text-base">
                    {formatCurrency(grandTotalSum)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Summary by Responsible when viewing ALL responsibles */}
      {selectedRespId === 'all' && responsibleSummaries.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              <span>Resumen por Responsable ({formatMonthYear(selectedMonth)})</span>
            </h3>
            <span className="text-xs text-slate-500 font-medium">
              {responsibleSummaries.length} {responsibleSummaries.length === 1 ? 'responsable' : 'responsables'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Responsable</th>
                  <th className="py-3 px-4 text-right">Suma Compras</th>
                  <th className="py-3 px-4 text-right">Gastos Admin</th>
                  <th className="py-3 px-4 text-right">Total a Pagar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {responsibleSummaries.map((rs) => (
                  <tr
                    key={rs.responsibleId}
                    onClick={() => setSelectedRespId(rs.responsibleId)}
                    className="hover:bg-indigo-50/40 transition-colors cursor-pointer"
                    title="Haz clic para ver el detalle individual"
                  >
                    <td className="py-3 px-4 font-semibold text-slate-800">{rs.responsibleName}</td>
                    <td className="py-3 px-4 text-right font-medium">{formatCurrency(rs.purchasesSum)}</td>
                    <td className="py-3 px-4 text-right font-medium text-amber-700">
                      {formatCurrency(rs.adminFee)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-indigo-700">
                      {formatCurrency(rs.totalToPay)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
