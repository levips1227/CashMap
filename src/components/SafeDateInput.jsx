import { useEffect, useRef, useState } from 'react';
import { isCompleteDate } from './dateValidation';

export default function SafeDateInput({ value, onChange, type = 'date', ...props }) {
  const ref = useRef(null);
  const [error, setError] = useState(false);
  useEffect(() => { if (ref.current && document.activeElement !== ref.current) ref.current.value = value; }, [value]);
  return <><input {...props} ref={ref} type={type} defaultValue={value} aria-invalid={error || undefined} onChange={(event) => {
    if (isCompleteDate(event.currentTarget.value, type)) { setError(false); onChange(event.currentTarget.value); }
  }} onBlur={(event) => {
    if (!isCompleteDate(event.currentTarget.value, type)) { event.currentTarget.value = value; setError(true); }
  }} />{error && <span className="field-hint" role="status">Enter a complete, valid {type === 'month' ? 'month and year' : 'date'}.</span>}</>;
}
