'use client';

import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState, type InputHTMLAttributes } from 'react';
import { useI18n } from '@/i18n/provider';
import styles from './DatePicker.module.css';

type Props = Pick<InputHTMLAttributes<HTMLInputElement>, 'aria-invalid'> & {
  id: string;
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (date: string) => void;
};

function iso(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
}

export function DatePicker({ id, label, value, min, max, onChange, ...aria }: Props) {
  const { locale, t } = useI18n();
  const input = useRef<HTMLInputElement>(null);

  const [month, setMonth] = useState<Date | null>(null);
  const today = iso(new Date());
  const disabled = (day: string) => !!((min && day < min) || (max && day > max));

  function toggle() {
    const start = value || (max && today > max ? max : min && today < min ? min : today);
    setMonth(month ? null : new Date(start.slice(0, 7) + '-01T12:00:00'));
  }

  function close() {
    setMonth(null);
    input.current?.focus();
  }

  function choose(day: string) {
    onChange(day);
    close();
  }

  function calendar(view: Date) {
    const date = (day: number, offset = 0) => new Date(view.getFullYear(), view.getMonth() + offset, day, 12);
    const offset = (view.getDay() + 6) % 7;
    const count = date(0, 1).getDate();
    const title = view.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return (
      <div id={id + '-popup'} role="dialog" aria-label={label + ' …'}
        className={'mp-pop ' + styles.panel}>
        <div className="mp-head">
          <button type="button" className="mp-nav" aria-label={t('monthly.period.prevMonth')}
            onClick={() => setMonth(date(1, -1))}><ChevronLeft size={16} /></button>
          <strong className="mp-year" aria-live="polite">{title}</strong>
          <button type="button" className="mp-nav" aria-label={t('monthly.period.nextMonth')}
            onClick={() => setMonth(date(1, 1))}><ChevronRight size={16} /></button>
        </div>
        <div className={styles.days}>
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{date(1 - offset + i).toLocaleDateString(locale, { weekday: 'short' })}</span>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const day = date(i + 1);
            const key = iso(day);
            return (
              <button type="button" key={key} disabled={disabled(key)}
                style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                className={key === value ? 'mp-month on' : 'mp-month'}
                aria-label={day.toLocaleDateString(locale, { dateStyle: 'long' })}
                aria-current={key === today ? 'date' : undefined}
                aria-pressed={key === value} onClick={() => choose(key)}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className={styles.footer}>
          <button type="button" className="mp-month" onClick={() => choose('')}>{t('select.clear')}</button>
          <button type="button" className="mp-month" disabled={disabled(today)}
            onClick={() => choose(today)}>{t('cockpit.calendar.legend.today')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMonth(null); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && month) close();
        if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); toggle(); }
      }}>
      <input ref={input} id={id} type="date" lang={locale} value={value} min={min} max={max}
        {...aria} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { e.preventDefault(); input.current?.focus(); if (!month) toggle(); }} />
      <button type="button" className={'mp-nav ' + styles.trigger} aria-label={label + ' …'}
        aria-haspopup="dialog" aria-expanded={!!month} aria-controls={month ? id + '-popup' : undefined}
        onClick={(e) => { e.currentTarget.focus(); toggle(); }}><Calendar size={15} /></button>
      {month && calendar(month)}
    </div>
  );
}