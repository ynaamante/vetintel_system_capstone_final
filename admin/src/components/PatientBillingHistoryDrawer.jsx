import { useEffect, useRef, useState } from 'react';
import { apiFetch as fetch } from '../utils/apiFetch.js';
import { invoiceBalance, invoiceNumber, invoicePaymentStatus, paymentMethodOptions } from '../utils/billingView';
import { formatDateText, formatDateTimeText } from '../utils/dateFormatting';
import { createPortal } from 'react-dom';
import StatusIndicator from './StatusIndicator';
import './patientBillingHistoryDrawer.css';

function paymentMethodLabel(payment) {
  const method = String(payment.metadata?.payment_channel || payment.method || '').toLowerCase();
  return paymentMethodOptions.find(option => option.value === method)?.label
    || (method ? method.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'Not recorded');
}

export default function PatientBillingHistoryDrawer({ invoice, patient, user, onClose }) {
  const dialog = useRef(null);
  const [payments, setPayments] = useState(null);
  const [paymentError, setPaymentError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      trigger?.focus?.();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
    const query = new URLSearchParams({ clinic_id: user.clinic_id, invoice_id: invoice.id });
    fetch(`${apiUrl}/clinic-records/payments?${query}`, {
      headers: { Authorization: `Bearer ${user.token}` },
      signal: controller.signal,
      cache: 'no-store',
    }).then(async response => {
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) throw new Error('Unable to load payments for this invoice.');
      if (!controller.signal.aborted) setPayments(data.filter(payment => String(payment.invoice_id) === String(invoice.id)));
    }).catch(() => {
      if (!controller.signal.aborted) setPaymentError('Unable to load payments for this invoice.');
    });
    return () => controller.abort();
  }, [invoice.id, user.clinic_id, user.token]);

  const number = invoiceNumber(invoice);
  const status = invoicePaymentStatus(invoice);
  const currency = /^[A-Z]{3}$/.test(invoice.currency) ? invoice.currency : 'PHP';
  const formatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency });
  const money = value => value == null || value === '' || !Number.isFinite(Number(value))
    ? '—'
    : formatter.format(Number(value));
  const items = Array.isArray(invoice.items) ? invoice.items : [];

  return createPortal(
    <dialog
      ref={dialog}
      className="patient-billing-drawer"
      aria-labelledby="patient-billing-drawer-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="patient-billing-shell">
        <header className="patient-billing-header">
          <div>
            <h2 id="patient-billing-drawer-title">Invoice Details</h2>
            <p>{number} <StatusIndicator status={status} /></p>
          </div>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <div className="patient-billing-content">
          <section className="patient-billing-section">
            <h3>Invoice Information</h3>
            <dl className="patient-billing-fields">
              <div><dt>Patient</dt><dd>{patient.name}</dd></div>
              <div><dt>Owner</dt><dd>{invoice.owner || patient.owner || 'Not recorded'}</dd></div>
              <div><dt>Date Issued</dt><dd>{formatDateText(invoice.issued_at, undefined, 'Not recorded')}</dd></div>
              <div><dt>Due Date</dt><dd>{formatDateText(invoice.due_date || invoice.metadata?.due_date, undefined, 'Not recorded')}</dd></div>
            </dl>
          </section>
          <section className="patient-billing-section">
            <h3>Charges</h3>
            {items.length ? (
              <div className="patient-billing-table">
                <table>
                  <thead><tr><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Amount</th></tr></thead>
                  <tbody>{items.map(item => <tr key={item.id}><td>{item.description || 'Clinic service'}</td><td>{item.quantity ?? '—'}</td><td>{money(item.line_total)}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p>No line items recorded.</p>}
            <dl className="patient-billing-totals">
              <div><dt>Subtotal</dt><dd>{money(invoice.subtotal)}</dd></div>
              <div><dt>Tax</dt><dd>{money(invoice.tax)}</dd></div>
              <div><dt>Total</dt><dd>{money(invoice.total)}</dd></div>
              <div><dt>Paid</dt><dd>{money(invoice.amount_paid)}</dd></div>
              {status !== 'Void' && <div><dt>Balance Due</dt><dd>{money(invoiceBalance(invoice))}</dd></div>}
            </dl>
          </section>
          <section className="patient-billing-section">
            <h3>Payments</h3>
            {paymentError ? <p role="alert">{paymentError}</p> : payments === null
              ? <p role="status">Loading payments…</p>
              : payments.length ? (
                <ul className="patient-billing-payments">
                  {payments.map(payment => (
                    <li key={payment.id}>
                      <div>
                        <strong>{paymentMethodLabel(payment)}</strong>
                        <span>{formatDateTimeText(payment.paid_at, undefined, 'Date not recorded')}</span>
                        {payment.reference && <span>Reference {payment.reference}</span>}
                      </div>
                      <strong>{money(payment.amount)}</strong>
                    </li>
                  ))}
                </ul>
              ) : <p>No payments recorded for this invoice.</p>}
          </section>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
