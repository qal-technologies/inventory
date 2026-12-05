'use client';
import { useSales } from '@/lib/hooks/useSales';
import { useQuery } from '@tanstack/react-query';
import { fetchSaleMonths } from '@/lib/services/sales';
import { motion } from 'framer-motion';
import { CheckCircle2, Receipt, RefreshCw, X, XCircleIcon } from 'lucide-react';
import { useMemo, useState, useEffect } from 'react';
import { format } from 'date-fns';
import { useBranches } from '@/lib/hooks/useBranches';
import { useSessionStore } from '@/store/sessionStore';
import { formatMonthLabel, toDate } from '@/lib/utils/dateUtils';
import type { Sale, SaleItem } from '@/lib/firebase/converters';
import { siteConfig } from '@/lib/site-config';
import canAccessPage from '@/lib/auth/access';
import { mockRefundSale } from '@/lib/services/mock-store';

export default function AdminHistoryPage() {
  const { branchId, setBranch, month, setMonth, user } = useSessionStore();

  const [salesList, setSalesList] = useState<Sale[]>([]);
  const [currentSale, setCurrentSale] = useState<Sale | null>();

  const [currentLastId, setCurrentLastId] = useState<string | undefined>(
    undefined,
  );

  // Reset list when filters change
  useEffect(() => {
    setSalesList([]);
    setCurrentLastId(undefined);
  }, [branchId, month]);

  // Pass branchId and month constraints directly to useSales, and disable useFullCache
  const {
    data: salesResult,
    isLoading,
    isFetching,
    refetch,
  } = useSales(
    branchId || undefined,
    30,
    currentLastId,
    month || undefined,
    false,
  );

  const isActuallyLoading = isLoading || (isFetching && salesList.length === 0);

  // Update salesList when salesResult changes
  useEffect(() => {
    if (salesResult?.sales) {
      if (!currentLastId) {
        setSalesList(salesResult.sales);
      } else {
        setSalesList((prev) => {
          const existingIds = new Set(prev.map((s: Sale) => s.id));
          const filteredNew = salesResult.sales.filter(
            (s: Sale) => !existingIds.has(s.id),
          );
          return [...prev, ...filteredNew];
        });
      }
    }
  }, [salesResult?.sales, currentLastId]);

  const currency = siteConfig.branding.currencySymbol || '₦';

  const { data: branches } = useBranches();

  // Fetch available months with sales
  const { data: availableMonths } = useQuery({
    queryKey: ['sale-months'],
    queryFn: () => fetchSaleMonths(undefined),
  });

  const monthOptions = useMemo(() => {
    return (availableMonths || []).map((ym) => ({
      value: ym,
      label: formatMonthLabel(ym),
    }));
  }, [availableMonths]);

  // Use pre-computed server-side stats directly from the query result
  const totalRevenue = salesResult?.stats?.totalRevenue || 0;
  const totalProfit = salesResult?.stats?.totalProfit || 0;
  const totalDiscount = salesResult?.stats?.totalDiscount || 0;

  const displaySales = salesList;

  if (!canAccessPage(user, '/admin/history')) return null;

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 12,
        }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Receipt
            size={30}
            color='var(--accent-deep)'
          />{' '}
          Sales
        </h1>
        <div className='flex items-center gap-1 flex-wrap'>
          <button
            className='btn btn-ghost w-15 h-10'
            onClick={async () => {
              setSalesList([]);
              setCurrentLastId(undefined);
              const { salesCache } = require('@/lib/cache/salesCache');
              salesCache.invalidate();

              // Trigger a recalculation of stats document for current active filters
              const params = new URLSearchParams();
              if (branchId) params.set('branchId', branchId);
              if (month) params.set('month', month);
              params.set('limit', '1');
              params.set('refresh', 'true');
              try {
                await fetch(`/api/sales?${params.toString()}`);
              } catch (e) {
                console.error(e);
              }

              refetch();
            }}
            disabled={isFetching}
            title='Refresh cache'>
            <RefreshCw
              size={18}
              className={isFetching ? 'spin' : ''}
            />
          </button>
          {/* Branch filter */}
          <select
            className='input-base'
            style={{
              width: 'auto',
              minWidth: 150,
              height: 40,
              padding: '0 10px',
            }}
            value={branchId || ''}
            onChange={(e) => {
              const bId = e.target.value;
              const bName = branches?.find((b) => b.id === bId)?.name || null;
              setBranch(bId || null, bName);
            }}>
            <option value=''>All Branches</option>
            {branches?.map((b) => (
              <option
                key={b.id}
                value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          {/* Month filter */}
          <select
            className='input-base'
            style={{
              width: 'auto',
              minWidth: 160,
              height: 40,
              padding: '0 10px',
            }}
            value={month || ''}
            onChange={(e) => setMonth(e.target.value || null)}>
            <option value=''>All Months</option>
            {monthOptions.map((m) => (
              <option
                key={m.value}
                value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary cards */}
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.5 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.5, y: 10 }}
        className='stats-grid'
        style={{
          gridTemplateColumns: 'repeat(3, 1fr)',
          marginBottom: 20,
          overflowX: 'auto',
          scrollBehavior: 'smooth',
        }}>
        <div className='stat-card'>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Total Revenue
          </p>
          <p style={{ fontSize: '1.5rem', fontWeight: 800, marginInline: 5 }}>
            {currency}
            {totalRevenue.toLocaleString()}
          </p>
        </div>
        <div className='stat-card'>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Total Profit
          </p>
          <p
            style={{
              fontSize: '1.5rem',
              fontWeight: 800,
              color: 'var(--success)',
              marginInline: 5,
            }}>
            {currency}
            {totalProfit.toLocaleString()}
          </p>
        </div>
        <div className='stat-card'>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Discounts
          </p>
          <p
            style={{
              fontSize: '1.5rem',
              fontWeight: 800,
              color: 'var(--danger)',
              marginInline: 5,
            }}>
            {currency}
            {totalDiscount.toLocaleString()}
          </p>
        </div>
      </motion.div>

      {/* Sales table */}
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.5 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.5, y: 10 }}
        className='glass relative p-0 overflow-auto'>
        <table className='inv-table'>
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Branch</th>
              <th>Item(s)</th>
              <th>Total</th>
              <th>Profit</th>
            </tr>
          </thead>
          <tbody>
            {isActuallyLoading ?
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: 6 }).map((_, j) => (
                    <td key={j}>
                      <div
                        className='skeleton'
                        style={{ height: 16, width: '80%' }}
                      />
                    </td>
                  ))}
                </tr>
              ))
            : !isActuallyLoading && salesList.length === 0 ?
              <tr>
                <td
                  colSpan={6}
                  style={{
                    textAlign: 'center',
                    padding: 40,
                    color: 'var(--text-muted)',
                  }}>
                  {branchId || month ?
                    'No sales found for the selected filters'
                  : 'No sales yet'}
                </td>
              </tr>
            : displaySales.map((sale, i) => {
                const d = toDate(sale.createdAt);
                return (
                  <motion.tr
                    key={sale.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    onDoubleClick={() => setCurrentSale(sale)}
                    transition={{ delay: i * 0.02 }}>
                    <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                      {d ? format(d, 'MMM d, yyyy') : '—'}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {d ? format(d, 'h:mm a') : '—'}
                    </td>
                    <td
                      style={{ fontWeight: 600, color: 'var(--accent-deep)' }}>
                      {sale.branchName || 'General'}
                    </td>
                    <td>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}>
                        {sale.items.map((it: SaleItem, idx: number) => (
                          <div
                            className={`flex items-start sm:items-center gap-2 text-xs p-1 w-fit
                              ${
                                (
                                  sale.items.length > 1 &&
                                  idx + 1 !== sale.items.length
                                ) ?
                                  'border-b border-border'
                                : 'border-none'
                              }
                            `}
                            key={idx}>
                            <span>{it.name || 'Product'}</span>
                            <span
                              className='badge badge-pink'
                              style={{
                                padding: '2px 6px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                              }}>
                              {it.qty}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td
                      style={{
                        fontWeight: 600,
                        color:
                          sale.status === 'refunded' ?
                            'var(--danger)'
                          : undefined,
                        whiteSpace: 'nowrap',
                      }}>
                      {sale.status === 'refunded' && '- '}
                      {currency}
                      {(sale.total || 0).toLocaleString()}
                    </td>
                    <td
                      style={{
                        fontWeight: 600,
                        color:
                          sale.status === 'completed' ?
                            'var(--success)'
                          : 'var(--danger)',
                        whiteSpace: 'nowrap',
                      }}>
                      {sale.status === 'completed' ?
                        <div className='flex flex-col items-center justify-center'>
                          <p>
                            + {currency}
                            {(sale.profit || 0).toLocaleString()}
                          </p>

                          {siteConfig.branding.canRefund && (
                            <button
                              className='btn h-6 mt-0.5 p-0 text-xs px-3 text-brand-secondary border border-border rounded-sm'
                              disabled={
                                sale.status !== 'completed' ||
                                !siteConfig.branding.canRefund
                              }
                              onClick={async () => {
                                if (!siteConfig.branding.canRefund) return;
                                const reason = prompt(
                                  'Reason for refund? \n This cannot be undone.',
                                );
                                if (!reason?.trim()) return;
                                try {
                                  if (siteConfig.useMock)
                                    mockRefundSale(sale.id, reason);
                                  else {
                                    const response = await fetch(
                                      `/api/sales/${encodeURIComponent(sale.id)}/refund`,
                                      {
                                        method: 'POST',
                                        headers: {
                                          'Content-Type': 'application/json',
                                        },
                                        body: JSON.stringify({ reason }),
                                      },
                                    );
                                    const result = await response.json();
                                    if (!response.ok)
                                      throw new Error(
                                        result.error || 'Refund failed',
                                      );
                                  }
                                  await refetch();
                                  setSalesList((items) =>
                                    items.map((item) =>
                                      item.id === sale.id ?
                                        ({
                                          ...item,
                                          status: 'refunded',
                                          refundReason: reason,
                                        } as Sale)
                                      : item,
                                    ),
                                  );
                                } catch (e) {
                                  alert(
                                    e instanceof Error ?
                                      e.message
                                    : 'Refund failed',
                                  );
                                }
                              }}>
                              Refund
                            </button>
                          )}
                        </div>
                      : 'Refunded'}
                    </td>
                  </motion.tr>
                );
              })
            }
          </tbody>
        </table>
      </motion.div>

      <SaleView
        sale={currentSale}
        nullSale={setCurrentSale}
      />

      {salesResult?.hasMore && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            marginTop: 28,
            marginBottom: 48,
          }}>
          <button
            onClick={() => {
              if (salesList.length > 0) {
                const lastItem = salesList[salesList.length - 1];
                setCurrentLastId(lastItem.id);
              }
            }}
            disabled={isFetching}
            style={{
              width: 'auto',
              minWidth: 160,
              padding: '12px 28px',
              border: 'none',
              borderRadius: '24px',
              backgroundColor: 'var(--accent-deep)',
              color: '#ffffff',
              fontSize: '0.9rem',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(217, 111, 135, 0.3)',
              transition: 'all 0.2s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: isFetching ? 0.75 : 1,
            }}>
            {isFetching ?
              <>
                <RefreshCw
                  size={16}
                  className='spin'
                />
                <span>Loading...</span>
              </>
            : 'More Sales'}
          </button>
        </div>
      )}
    </div>
  );
}

function SaleView({
  sale,
  nullSale,
}: {
  sale?: Sale | null;
  nullSale: (v: null) => void;
}) {
  if (!sale) return null;

  const d = toDate(sale.createdAt);
  const rd = toDate(sale.refundedAt) || '';

  const infoData = [
    { title: 'Date', info: d ? format(d, 'MMM d, yyyy') : '-' },
    { title: 'Time', info: d ? format(d, 'h:mm a') : '-' },
    { title: 'Branch', info: sale.branchName },
    { title: 'Total Sales', info: sale.items.length || 0 },
  ];

  const priceData = [
    { title: 'Subtotal', info: sale.subtotal.toLocaleString() },
    { title: 'Discount', info: sale.discount.toLocaleString() },
    { title: 'Total', info: sale.total.toLocaleString() },
    { title: 'Profit', info: sale.profit.toLocaleString() },
  ];

  return (
    <motion.div
      initial={{ opacity: 0.1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className='w-screen h-screen fixed inset-0 z-99999 bg-black/10 backdrop-blur-sm flex justify-center'>
      <motion.div
        initial={{ y: 10 }}
        animate={{ y: 0 }}
        exit={{ y: 10 }}
        className='w-full max-w-xl rounded-xl bg-white h-[90vh] self-end sm:self-center relative shadow-md'>
        <div className='flex items-center justify-end p-3'>
          <button
            onClick={() => nullSale(null)}
            className='p-1 h-8 w-8 bg-primary/4 rounded-full text-primary cursor-pointer'>
            <X />
          </button>
        </div>

        <label className='px-3.5 font-bold text-lg text-brand-secondary mt-6'>
          Info
        </label>
        <div className='grid grid-cols-2 sm:grid-cols-3 px-3 pb-1 border-b sm:border-y border-border'>
          {infoData.map((p) => (
            <div className='border-t border-border py-1 text-sm sm:border-none'>
              <b>{p.title}: </b>

              <span>{p.info}</span>
            </div>
          ))}
        </div>

        {sale?.worker?.trim() && (
          <div className='flex gap-1 items-center mt-2 px-3.5'>
            <label className='font-bold text-brand-secondary'>
              Sales by:
            </label>
            <p className='text-sm'>{sale?.worker || 'None'}</p>
          </div>
        )}

        <label className='flex items-center gap-2 px-3 mt-5 text-brand-secondary font-bold text-xl'>
          Sales{' '}
          <span className='h-5 w-5 items-center justify-center flex bg-primary text-sm text-white rounded-full'>
            {sale.items.length || 0}{' '}
          </span>
        </label>

        <div className='px-4 grid gap-5 h-fit max-h-[70%] overflow-y-auto pb-22'>
          <div className='grid gap-1'>
            {sale.items.map((item, idx) => (
              <motion.div
                key={item.name + idx}
                transition={{ delay: idx * 0.02 }}
                className='border-b border-border mb-2 pb-2'>
                <p className='font-bold tracking-wide'>
                  {item.name}{' '}
                  <span className='text-sm'>
                    {item.qty > 1 && `(${item.qty})`}
                  </span>
                </p>
                <div className='grid px-2 sm:grid-cols-2 lg:grid-cols-3 text-sm border-l-4 border-brand-secondary'>
                  <div>
                    <b>Bought: </b>
                    <span>
                      {siteConfig.branding.currencySymbol}
                      {item.buyingPrice.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <b>Sold for: </b>
                    <span>
                      {siteConfig.branding.currencySymbol}
                      {item.sellingPrice.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <b>Profit: </b>
                    <span>
                      +{siteConfig.branding.currencySymbol}
                      {item.itemProfit.toLocaleString()}
                    </span>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>

          <div className=''>
            <label className='font-bold text-xl text-brand-secondary'>
              Summary
            </label>
            {priceData.map((p) => (
              <div className='py-1 text-sm'>
                <b>{p.title}: </b>

                <span>
                  {siteConfig.branding.currencySymbol}
                  {p.info}
                </span>
              </div>
            ))}
            <div className='py-1 text-sm'>
              <b>Margin: </b>

              <span>{sale.profitMargin}%</span>
            </div>

            <div className='flex gap-1 items-center mt-2 text-sm'>
              {sale.status === 'completed' ?
                <CheckCircle2 className='text-success w-4 h-4' />
              : <XCircleIcon className='text-site-danger w-4 h-4' />}
              <p
                className={`text-brand-secondary uppercase font-bold mr-1 ${sale.status === 'completed' ? 'text-success' : 'text-site-danger'}`}>
                Status:
              </p>

              {sale.status === 'completed' ? 'Completed' : 'Refunded'}
            </div>

            {sale.status === 'refunded' && sale.refundReason && (
              <div className='grid'>
                <div className='flex flex-wrap gap-3 items-center justify-between'>
                  {sale.refundedByName?.trim() && (
                    <div className='py-1 text-sm'>
                      <b>Refunded by: </b>

                      <span>{sale.refundedByName}</span>
                    </div>
                  )}

                  <div className='py-1 text-sm'>
                    <b>Refund Date: </b>

                    <span>{format(rd, 'MMM d, yyyy')}</span>
                  </div>

                  <div className='py-1 text-sm'>
                    <b>Refund Time: </b>

                    <span>{format(rd, 'hh:mm a')}</span>
                  </div>
                </div>

                <p className='font-bold captialize'>Reason:</p>
                <p className='text-sm text-muted p-2 bg-warning/5 border-l-3 border-warning'>
                  {sale.refundReason?.trim() || 'This is a reason'}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className='w-full absolute bottom-1 flex items-center justify-center p-2'>
          <button
            disabled={!sale}
            onClick={() => nullSale(null)}
            className='btn btn-primary w-1/2 h-10'>
            <XCircleIcon /> Close
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
