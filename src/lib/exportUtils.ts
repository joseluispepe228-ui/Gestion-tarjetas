import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { CreditCard, Responsible, Purchase, MonthlyStatement, AdminFeeAllocation } from '../types';
import { formatCurrency, formatMonthYear } from './utils';

export interface ReportItem {
  id: string;
  purchaseDescription: string;
  cardName: string;
  installmentString: string; // e.g. "4-10"
  purchaseDate: string;
  installmentBaseAmount: number;
  percentageToPay: number;
  installmentEffectiveAmount: number;
  responsibleName: string;
}

export interface ResponsibleReportSummary {
  responsibleId: string;
  responsibleName: string;
  purchasesSum: number;
  adminFee: number;
  totalToPay: number;
  purchasesCount: number;
}

export function generateExcelReport({
  month,
  responsible,
  card,
  items,
  totalInstallments,
  totalAdminFees,
  grandTotal,
  responsibleSummaries,
  cards,
  responsibles,
  purchases,
}: {
  month: string;
  responsible?: Responsible;
  card?: CreditCard;
  items: ReportItem[];
  totalInstallments: number;
  totalAdminFees: number;
  grandTotal: number;
  responsibleSummaries?: ResponsibleReportSummary[];
  cards: CreditCard[];
  responsibles: Responsible[];
  purchases: Purchase[];
  statements: MonthlyStatement[];
  adminFees: AdminFeeAllocation[];
}) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Reporte de Cobro (compras sin prorratear gasto admin fila por fila, con totales abajo)
  const reportRows: Record<string, string | number>[] = items.map((item, index) => ({
    'N°': index + 1,
    'Responsable': item.responsibleName,
    'Tarjeta': item.cardName,
    'Detalle de Compra': item.purchaseDescription,
    'Fecha Compra': item.purchaseDate,
    'Cuotas (ej. 4-10)': item.installmentString,
    'Valor Cuota Base ($)': item.installmentBaseAmount,
    '% a Pagar': `${item.percentageToPay}%`,
    'Valor Cuota ($)': item.installmentEffectiveAmount,
  }));

  const comprasLabel = card ? `SUMA COMPRAS (${card.name.toUpperCase()})` : 'SUMA COMPRAS (TODAS LAS TARJETAS)';
  reportRows.push({
    'N°': '',
    'Responsable': '',
    'Tarjeta': '',
    'Detalle de Compra': comprasLabel,
    'Fecha Compra': '',
    'Cuotas (ej. 4-10)': '',
    'Valor Cuota Base ($)': '',
    '% a Pagar': '',
    'Valor Cuota ($)': totalInstallments,
  });
  reportRows.push({
    'N°': '',
    'Responsable': '',
    'Tarjeta': '',
    'Detalle de Compra': 'GASTOS ADMINISTRATIVOS',
    'Fecha Compra': '',
    'Cuotas (ej. 4-10)': '',
    'Valor Cuota Base ($)': '',
    '% a Pagar': '',
    'Valor Cuota ($)': totalAdminFees,
  });
  reportRows.push({
    'N°': '',
    'Responsable': '',
    'Tarjeta': '',
    'Detalle de Compra': 'TOTAL A PAGAR',
    'Fecha Compra': '',
    'Cuotas (ej. 4-10)': '',
    'Valor Cuota Base ($)': '',
    '% a Pagar': '',
    'Valor Cuota ($)': grandTotal,
  });

  const ws1 = XLSX.utils.json_to_sheet(reportRows);
  XLSX.utils.book_append_sheet(wb, ws1, 'Cobros del Mes');

  // Sheet 2: Resumen por Responsable (when available)
  if (responsibleSummaries && responsibleSummaries.length > 0) {
    const summaryRows: Record<string, string | number>[] = responsibleSummaries.map((rs) => ({
      'Responsable': rs.responsibleName,
      'Cantidad Compras': rs.purchasesCount,
      'Suma Compras ($)': rs.purchasesSum,
      'Gastos Administrativos ($)': rs.adminFee,
      'Total A Pagar ($)': rs.totalToPay,
    }));
    summaryRows.push({
      'Responsable': 'TOTAL GENERAL',
      'Cantidad Compras': responsibleSummaries.reduce((s, r) => s + r.purchasesCount, 0),
      'Suma Compras ($)': responsibleSummaries.reduce((s, r) => s + r.purchasesSum, 0),
      'Gastos Administrativos ($)': responsibleSummaries.reduce((s, r) => s + r.adminFee, 0),
      'Total A Pagar ($)': responsibleSummaries.reduce((s, r) => s + r.totalToPay, 0),
    });
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen Responsables');
  }

  // Sheet 3: Base de Datos de Compras
  const dbRows = purchases.map((p) => {
    const cardObj = cards.find((c) => c.id === p.cardId);
    const respObj = responsibles.find((r) => r.id === p.responsibleId);
    return {
      'ID Compra': p.id,
      'Tarjeta': cardObj ? cardObj.name : p.cardId,
      'Responsable': respObj ? respObj.name : p.responsibleId,
      'Fecha Compra': p.purchaseDate,
      'Primer Mes Cobro': p.firstPaymentMonth,
      'Detalle': p.description,
      'Monto Total ($)': p.totalAmount,
      'N° Cuotas': p.installmentsCount,
      'Valor Cuota ($)': p.installmentAmount,
      '% Responsable': `${p.percentageToPay}%`,
      'Notas': p.notes || '',
    };
  });
  const wsDb = XLSX.utils.json_to_sheet(dbRows);
  XLSX.utils.book_append_sheet(wb, wsDb, 'Base Datos Compras');

  // Generate file name
  const respName = responsible ? responsible.name.replace(/\s+/g, '_') : 'Todos';
  const fileName = `Detalle_Cobro_${formatMonthYear(month)}_${respName}.xlsx`;

  XLSX.writeFile(wb, fileName);
}

export function generatePDFReport({
  month,
  responsible,
  card,
  items,
  totalInstallments,
  totalAdminFees,
  grandTotal,
  responsibleSummaries,
}: {
  month: string;
  responsible?: Responsible;
  card?: CreditCard;
  items: ReportItem[];
  totalInstallments: number;
  totalAdminFees: number;
  grandTotal: number;
  responsibleSummaries?: ResponsibleReportSummary[];
}) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const formattedMonth = formatMonthYear(month);

  // Header background bar
  doc.setFillColor(248, 250, 252); // slate-50
  doc.rect(0, 0, 210, 42, 'F');

  doc.setDrawColor(226, 232, 240); // slate-200
  doc.line(0, 42, 210, 42);

  // Title
  doc.setTextColor(30, 41, 59); // slate-800
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('DETALLE DE COBRO', 14, 18);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text('Gestion Tarjetas De Credito', 14, 25);
  doc.text(`Fecha de Emisión: ${new Date().toLocaleDateString('es-CL')}`, 14, 31);

  // Filter Details Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);

  doc.text('PERÍODO:', 125, 18);
  doc.setFont('helvetica', 'normal');
  doc.text(formattedMonth, 152, 18);

  doc.setFont('helvetica', 'bold');
  doc.text('RESPONSABLE:', 125, 25);
  doc.setFont('helvetica', 'normal');
  doc.text(responsible ? responsible.name : 'Todos los miembros', 158, 25);

  doc.setFont('helvetica', 'bold');
  doc.text('TARJETA:', 125, 32);
  doc.setFont('helvetica', 'normal');
  doc.text(card ? card.name : 'Todas las tarjetas', 148, 32);

  // Table Columns without per-purchase admin fee
  const showRespCol = !responsible;
  const tableColumn = showRespCol
    ? ['Responsable', 'Tarjeta', 'Detalle de Compra', 'Cuotas', '% Pagar', 'Valor Cuota']
    : ['Tarjeta', 'Detalle de Compra', 'Cuotas', '% Pagar', 'Valor Cuota'];

  const tableRows = items.map((item) =>
    showRespCol
      ? [
          item.responsibleName,
          item.cardName,
          item.purchaseDescription,
          item.installmentString,
          `${item.percentageToPay}%`,
          formatCurrency(item.installmentEffectiveAmount),
        ]
      : [
          item.cardName,
          item.purchaseDescription,
          item.installmentString,
          `${item.percentageToPay}%`,
          formatCurrency(item.installmentEffectiveAmount),
        ]
  );

  let currentY = 48;

  if (tableRows.length > 0) {
    autoTable(doc, {
      startY: currentY,
      head: [tableColumn],
      body: tableRows,
      theme: 'striped',
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9,
      },
      bodyStyles: {
        fontSize: 8.5,
        textColor: [51, 65, 85],
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: showRespCol
        ? {
            0: { cellWidth: 32 },
            1: { cellWidth: 25 },
            2: { cellWidth: 66 },
            3: { cellWidth: 18, halign: 'center' },
            4: { cellWidth: 16, halign: 'center' },
            5: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
          }
        : {
            0: { cellWidth: 30 },
            1: { cellWidth: 85 },
            2: { cellWidth: 22, halign: 'center' },
            3: { cellWidth: 18, halign: 'center' },
            4: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
          },
      margin: { left: 14, right: 14 },
    });
    currentY = (doc as any).lastAutoTable.finalY + 8;
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(100, 116, 139);
    doc.text('No hay compras con cuota activa en este período.', 14, currentY + 4);
    currentY += 14;
  }

  // Ensure enough space for the summary box
  if (currentY + 42 > 282) {
    doc.addPage();
    currentY = 20;
  }

  // Summary Card Box (right below sum of purchases)
  doc.setFillColor(241, 245, 249); // slate-100
  doc.roundedRect(96, currentY, 100, 34, 2, 2, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(96, currentY, 100, 34, 2, 2, 'D');

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  const subtotalLabel = card ? `Suma Compras (${card.name}):` : 'Suma Compras (Todas las tarjetas):';
  doc.text(subtotalLabel, 101, currentY + 8.5);
  doc.text(formatCurrency(totalInstallments), 191, currentY + 8.5, { align: 'right' });

  doc.text('Gastos Administrativos:', 101, currentY + 16);
  doc.text(formatCurrency(totalAdminFees), 191, currentY + 16, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(101, currentY + 20, 191, currentY + 20);

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL A PAGAR:', 101, currentY + 28);
  doc.setTextColor(79, 70, 229); // Indigo primary
  doc.text(formatCurrency(grandTotal), 191, currentY + 28, { align: 'right' });

  currentY += 42;

  // Optional breakdown by responsible when exporting "Todos"
  if (!responsible && !card && responsibleSummaries && responsibleSummaries.length > 0) {
    if (currentY + 28 > 282) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('RESUMEN GENERAL POR RESPONSABLE', 14, currentY);
    currentY += 4;

    autoTable(doc, {
      startY: currentY,
      head: [['Responsable', 'Suma Compras', 'Gastos Admin', 'Total a Pagar']],
      body: responsibleSummaries.map((rs) => [
        rs.responsibleName,
        formatCurrency(rs.purchasesSum),
        formatCurrency(rs.adminFee),
        formatCurrency(rs.totalToPay),
      ]),
      theme: 'grid',
      headStyles: {
        fillColor: [79, 70, 229],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      bodyStyles: {
        fontSize: 8.5,
        textColor: [51, 65, 85],
      },
      columnStyles: {
        0: { cellWidth: 72 },
        1: { cellWidth: 36, halign: 'right' },
        2: { cellWidth: 36, halign: 'right' },
        3: { cellWidth: 38, halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;
  }

  // Payment note / Footer
  if (currentY + 12 > 285) {
    doc.addPage();
    currentY = 20;
  }
  doc.setFontSize(8);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(148, 163, 184);
  doc.text(
    'Por favor realizar la transferencia correspondiente indicando en el asunto el mes y nombre del responsable.',
    14,
    currentY
  );

  const respName = responsible ? responsible.name.replace(/\s+/g, '_') : 'Todos';
  const fileName = `Cobro_${formatMonthYear(month)}_${respName}.pdf`;

  doc.save(fileName);
}
