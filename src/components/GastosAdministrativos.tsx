import React, { useState, useMemo, useEffect } from 'react';
import { CreditCard, Responsible, MonthlyStatement, AdminFeeAllocation, Purchase } from '../types';
import {
  formatCurrency,
  formatMonthYear,
  getCurrentMonthStr,
  getInstallmentForMonth,
  GENERAL_ADMIN_FEE_CARD_ID,
  getResponsibleMonthlyAdminFee,
  cleanNumericInput,
  numberToInputValue,
} from '../lib/utils';
import {
  Calculator,
  Calendar,
  Save,
  Percent,
  Users,
  CheckCircle,
  RefreshCw,
  CreditCard as CardIcon,
  Info,
} from 'lucide-react';

interface GastosAdministrativosProps {
  cards: CreditCard[];
  responsibles: Responsible[];
  statements: MonthlyStatement[];
  adminFees: AdminFeeAllocation[];
  purchases: Purchase[];
  onSaveAdminFee: (allocation: AdminFeeAllocation) => void;
  onSaveMultipleAdminFees: (allocations: AdminFeeAllocation[]) => void;
}

export const GastosAdministrativos: React.FC<GastosAdministrativosProps> = ({
  cards,
  responsibles,
  statements,
  adminFees,
  purchases,
  onSaveMultipleAdminFees,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthStr());
  const [manualFees, setManualFees] = useState<{ [respId: string]: string }>({});
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<boolean>(false);

  // Per-card reference breakdown (read-only) so the user can see the difference for every card
  const cardBreakdowns = useMemo(() => {
    return cards.map((card) => {
      const stmt = statements.find((s) => s.cardId === card.id && s.month === selectedMonth);
      const statementTotal = stmt ? Number(stmt.statementTotal) || 0 : 0;
      const installmentsSum = purchases.reduce((sum, p) => {
        if (p.cardId === card.id) {
          const inst = getInstallmentForMonth(p, selectedMonth);
          if (inst) return sum + inst.effectiveAmountToPay;
        }
        return sum;
      }, 0);
      const difference = statementTotal - installmentsSum;
      return {
        card,
        hasStatement: Boolean(stmt),
        statementTotal,
        installmentsSum,
        difference,
      };
    });
  }, [cards, statements, purchases, selectedMonth]);

  // Global totals across ALL cards for selectedMonth
  const totalStatementsAllCards = cardBreakdowns.reduce((s, b) => s + b.statementTotal, 0);
  const totalInstallmentsAllCards = cardBreakdowns.reduce((s, b) => s + b.installmentsSum, 0);
  const rawDifferenceTotal = totalStatementsAllCards - totalInstallmentsAllCards;
  const differenceAmount = Math.max(0, rawDifferenceTotal);
  const statementsEnteredCount = cardBreakdowns.filter((b) => b.hasStatement).length;

  // Per-responsible purchase totals across ALL cards for selectedMonth
  const responsibleStatsMap = useMemo(() => {
    const map: { [respId: string]: { installmentsSum: number; purchasesCount: number; cardIds: Set<string> } } = {};
    responsibles.forEach((r) => {
      map[r.id] = { installmentsSum: 0, purchasesCount: 0, cardIds: new Set<string>() };
    });

    purchases.forEach((p) => {
      const inst = getInstallmentForMonth(p, selectedMonth);
      if (inst) {
        if (!map[p.responsibleId]) {
          map[p.responsibleId] = { installmentsSum: 0, purchasesCount: 0, cardIds: new Set<string>() };
        }
        map[p.responsibleId].installmentsSum += inst.effectiveAmountToPay;
        map[p.responsibleId].purchasesCount += 1;
        map[p.responsibleId].cardIds.add(p.cardId);
      }
    });

    return map;
  }, [purchases, responsibles, selectedMonth]);

  // Load saved general admin fees (or fall back to sum of legacy per-card records) into local draft state
  useEffect(() => {
    const initialMap: { [respId: string]: string } = {};
    responsibles.forEach((r) => {
      const resolved = getResponsibleMonthlyAdminFee(adminFees, selectedMonth, r.id);
      initialMap[r.id] = numberToInputValue(resolved.amount);
    });
    setManualFees(initialMap);
  }, [selectedMonth, adminFees, responsibles]);

  const responsiblesWithPurchases = responsibles.filter(
    (r) => (responsibleStatsMap[r.id]?.purchasesCount || 0) > 0
  );

  const handleInputChange = (respId: string, val: string) => {
    setManualFees((prev) => ({ ...prev, [respId]: cleanNumericInput(val) }));
  };

  // Helper: Prorate total difference equally among active responsibles
  const handleProrateEqually = () => {
    if (differenceAmount <= 0) return;
    const targetList = responsiblesWithPurchases.length > 0 ? responsiblesWithPurchases : responsibles;
    const count = targetList.length;
    if (count === 0) return;

    const share = Math.round(differenceAmount / count);
    const updatedMap: { [respId: string]: string } = { ...manualFees };

    responsibles.forEach((r) => {
      if (targetList.some((t) => t.id === r.id)) {
        updatedMap[r.id] = numberToInputValue(share);
      } else {
        updatedMap[r.id] = '';
      }
    });

    setManualFees(updatedMap);
  };

  // Helper: Prorate total difference proportionally to each responsible's total purchases across all cards
  const handleProrateProportionally = () => {
    if (differenceAmount <= 0 || totalInstallmentsAllCards <= 0) return;

    const updatedMap: { [respId: string]: string } = { ...manualFees };
    responsibles.forEach((r) => {
      const rSum = responsibleStatsMap[r.id]?.installmentsSum || 0;
      if (rSum > 0) {
        const propShare = Math.round((rSum / totalInstallmentsAllCards) * differenceAmount);
        updatedMap[r.id] = numberToInputValue(propShare);
      } else {
        updatedMap[r.id] = '';
      }
    });

    setManualFees(updatedMap);
  };

  // Save general monthly admin fees for each responsible (never deletes legacy per-card records)
  const handleSaveAll = () => {
    const allocationsToSave: AdminFeeAllocation[] = responsibles.map((r) => {
      const existingGeneral = adminFees.find(
        (a) =>
          a.cardId === GENERAL_ADMIN_FEE_CARD_ID &&
          a.month === selectedMonth &&
          a.responsibleId === r.id
      );
      const parsedVal = parseFloat(manualFees[r.id]);
      const val = isNaN(parsedVal) || parsedVal < 0 ? 0 : Math.round(parsedVal);

      return {
        id: existingGeneral ? existingGeneral.id : `${GENERAL_ADMIN_FEE_CARD_ID}_${selectedMonth}_${r.id}`,
        cardId: GENERAL_ADMIN_FEE_CARD_ID,
        month: selectedMonth,
        responsibleId: r.id,
        allocatedAmount: val,
      };
    });

    onSaveMultipleAdminFees(allocationsToSave);
    setSaveSuccessMsg(true);
    setTimeout(() => setSaveSuccessMsg(false), 2500);
  };

  const totalAllocatedInForm = Object.values(manualFees).reduce<number>(
    (s, v) => s + (Math.max(0, parseFloat(v as string) || 0)),
    0
  );
  const remainingToAllocate = differenceAmount - totalAllocatedInForm;

  const hasAnyGeneralSaved = adminFees.some(
    (a) => a.month === selectedMonth && a.cardId === GENERAL_ADMIN_FEE_CARD_ID
  );
  const hasAnyLegacySaved = adminFees.some(
    (a) => a.month === selectedMonth && a.cardId !== GENERAL_ADMIN_FEE_CARD_ID && a.allocatedAmount > 0
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-sm mb-1">
            <Calculator className="w-4 h-4" />
            <span>Módulo 3</span>
          </div>
          <h2 className="text-xl font-bold text-slate-800">Gastos Administrativos Generales del Mes</h2>
          <p className="text-sm text-slate-500">
            Ingresa manualmente el monto general de gastos administrativos para cada responsable, usando como referencia la diferencia total entre los estados de cuenta y la suma de todas las compras.
          </p>
        </div>

        {/* Month Selector */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 p-2 rounded-xl">
            <Calendar className="w-4 h-4 text-slate-500" />
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* Global Reconciliation Summary Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              1. Total Estados de Cuenta ({cards.length} tarjetas)
            </div>
            <div className="text-2xl font-extrabold text-slate-800">
              {formatCurrency(totalStatementsAllCards)}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {statementsEnteredCount} de {cards.length} tarjetas ingresadas en Módulo 2
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              2. Suma de Compras ({formatMonthYear(selectedMonth)})
            </div>
            <div className="text-2xl font-extrabold text-slate-800">
              {formatCurrency(totalInstallmentsAllCards)}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Suma de todas las cuotas de todas las tarjetas (Módulo 1)
            </p>
          </div>
        </div>

        <div className="bg-amber-50/90 p-5 rounded-2xl border border-amber-200 shadow-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-bold text-amber-800 uppercase tracking-wider mb-1">
              3. Diferencia Total a Repartir
            </div>
            <div className={`text-2xl font-extrabold ${rawDifferenceTotal < 0 ? 'text-rose-700' : 'text-amber-900'}`}>
              {formatCurrency(rawDifferenceTotal)}
            </div>
            <p className="text-xs text-amber-700 mt-1 font-medium">
              {rawDifferenceTotal < 0
                ? 'Las cuotas registradas superan el total de estados de cuenta ingresados'
                : 'Referencia total de gastos administrativos del mes'}
            </p>
          </div>
        </div>
      </div>

      {/* Reference Breakdown by Card (Read-only) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <CardIcon className="w-4 h-4 text-indigo-600" />
            <span>Referencia de Diferencia por Tarjeta ({formatMonthYear(selectedMonth)})</span>
          </h3>
          <span className="text-[11px] text-slate-500">Solo informativo</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {cardBreakdowns.map(({ card, hasStatement, statementTotal, installmentsSum, difference }) => (
            <div
              key={card.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: card.color || '#6366F1' }}
                  />
                  <span className="font-bold text-slate-800 text-sm">{card.name}</span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  {hasStatement ? 'Estado cargado' : 'Sin estado Módulo 2'}
                </span>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Total a pagar (Módulo 2):</span>
                  <span className="font-semibold text-slate-800">{formatCurrency(statementTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Suma compras (Módulo 1):</span>
                  <span className="font-semibold text-slate-800">{formatCurrency(installmentsSum)}</span>
                </div>
                <div className="flex justify-between pt-1.5 mt-1 border-t border-slate-200">
                  <span className="font-semibold text-slate-700">Diferencia:</span>
                  <span
                    className={`font-bold ${
                      difference > 0
                        ? 'text-amber-700'
                        : difference < 0
                        ? 'text-rose-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(difference)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* General Manual Allocation by Responsible */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Users className="w-5 h-5 text-indigo-600" />
              Asignación General por Responsable
            </h3>
            <p className="text-xs text-slate-500">
              Ingresa un único monto de gastos administrativos para cada familiar (por ejemplo: $5.000). En el reporte se sumará debajo del total de sus compras.
            </p>
          </div>

          {/* Assisted distribution buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleProrateEqually}
              disabled={differenceAmount <= 0}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Repartir por Igual</span>
            </button>
            <button
              onClick={handleProrateProportionally}
              disabled={differenceAmount <= 0 || totalInstallmentsAllCards <= 0}
              className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Percent className="w-3.5 h-3.5" />
              <span>Proporcional al Gasto</span>
            </button>
          </div>
        </div>

        {/* Helpful notice when showing legacy per-card sums for a month */}
        {!hasAnyGeneralSaved && hasAnyLegacySaved && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-800 text-xs">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <span>
              Mostrando la suma automática de los gastos administrativos que ya tenías ingresados por tarjeta para {formatMonthYear(selectedMonth)}. Tus registros anteriores se conservan intactos; si modificas y guardas aquí, se usará el nuevo monto general.
            </span>
          </div>
        )}

        {/* Responsibles Allocation List */}
        <div className="space-y-3">
          {responsibles.map((resp) => {
            const stats = responsibleStatsMap[resp.id] || {
              installmentsSum: 0,
              purchasesCount: 0,
              cardIds: new Set<string>(),
            };
            const resolved = getResponsibleMonthlyAdminFee(adminFees, selectedMonth, resp.id);
            const currentVal = manualFees[resp.id] ?? '';
            const numericFee = Math.max(0, parseFloat(currentVal) || 0);
            const estimatedTotal = stats.installmentsSum + numericFee;

            return (
              <div
                key={resp.id}
                className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-4 rounded-xl border border-slate-100 hover:border-slate-200 bg-slate-50/50 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-full ${resp.avatarBg} text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0`}
                  >
                    {resp.name.charAt(0)}
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-800 text-sm">{resp.name}</h4>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        {stats.purchasesCount > 0
                          ? `Compras del mes: ${formatCurrency(stats.installmentsSum)} (${stats.cardIds.size} ${stats.cardIds.size === 1 ? 'tarjeta' : 'tarjetas'})`
                          : 'Sin compras activas este mes'}
                      </span>
                      {!resolved.isGeneral && resolved.legacySum > 0 && (
                        <span className="text-indigo-600 font-medium">
                          · Suma anterior por tarjetas: {formatCurrency(resolved.legacySum)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                  <div className="flex items-center gap-2.5 w-full sm:w-auto">
                    <span className="text-xs text-slate-500 font-medium whitespace-nowrap">
                      Gasto Admin ($):
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="0"
                      value={currentVal}
                      onFocus={(e) => {
                        if (e.currentTarget.value === '0') e.currentTarget.select();
                      }}
                      onChange={(e) => handleInputChange(resp.id, e.target.value)}
                      className="w-full sm:w-36 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none text-right"
                    />
                  </div>

                  <div className="text-right min-w-[110px] hidden sm:block">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Total Estimado
                    </div>
                    <div className="text-sm font-bold text-indigo-700">
                      {formatCurrency(estimatedTotal)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer & Save */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="text-xs font-medium">
            <span className="text-slate-500">Total Asignado: </span>
            <span className="font-bold text-slate-800">{formatCurrency(totalAllocatedInForm)}</span>
            {differenceAmount > 0 && (
              <>
                <span className="text-slate-400"> de {formatCurrency(differenceAmount)}</span>
                {Math.abs(remainingToAllocate) > 1 ? (
                  <span
                    className={`ml-2 font-bold ${
                      remainingToAllocate > 0 ? 'text-amber-600' : 'text-rose-600'
                    }`}
                  >
                    (
                    {remainingToAllocate > 0
                      ? `Falta ${formatCurrency(remainingToAllocate)}`
                      : `Excedido ${formatCurrency(Math.abs(remainingToAllocate))}`}
                    )
                  </span>
                ) : (
                  <span className="ml-2 font-bold text-emerald-600">(Cuadrado)</span>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            {saveSuccessMsg && (
              <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1 animate-fadeIn">
                <CheckCircle className="w-4 h-4" />
                ¡Asignación guardada!
              </span>
            )}
            <button
              onClick={handleSaveAll}
              className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-5 py-2.5 rounded-xl shadow-sm transition-colors text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Guardar Asignaciones</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
