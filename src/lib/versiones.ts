/**
 * Reglas con fecha de inicio: una ciudad puede traer en su JSON un
 * `cambio_programado` con la regla nueva y el día en que empieza a regir.
 * Hasta ese día la página muestra la regla de hoy; desde ese día (hora de
 * Colombia) muestra la nueva, sin que nadie tenga que publicar a medianoche.
 *
 * Nació el 31 de diciembre de 2026: Cali estrenaba rotación el 1 de enero e
 * Ibagué el 4, y publicarlas antes mostraba la tabla nueva un día antes.
 */
import type { Ciudad } from './tipos';

const BASE = Symbol('ciudadBase');
type ConBase = Ciudad & { [BASE]?: Ciudad };

const fusionadas = new WeakMap<Ciudad, Ciudad>();

/** La versión de la ciudad que rige en `fechaISO` (AAAA-MM-DD, hora de Colombia) */
export function ciudadEnFecha(ciudad: Ciudad, fechaISO: string): Ciudad {
  const base = (ciudad as ConBase)[BASE] ?? ciudad;
  const cambio = base.cambio_programado;
  if (!cambio || fechaISO < cambio.desde) return base;
  let nueva = fusionadas.get(base);
  if (!nueva) {
    const vehiculos = { ...base.vehiculos } as Record<string, unknown>;
    for (const [tipo, campos] of Object.entries(cambio.vehiculos ?? {})) {
      vehiculos[tipo] = { ...(vehiculos[tipo] as object), ...campos };
    }
    nueva = { ...base, ...(cambio.campos ?? {}), vehiculos } as Ciudad;
    delete (nueva as Partial<Ciudad>).cambio_programado;
    Object.defineProperty(nueva, BASE, { value: base, enumerable: false });
    fusionadas.set(base, nueva);
  }
  return nueva;
}

const formatoColombia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
let cacheHoy = { ms: 0, iso: '' };

/** Hoy en Colombia como AAAA-MM-DD (se recalcula como mucho una vez por segundo) */
export function hoyColombiaISO(): string {
  const ahora = Date.now();
  if (ahora - cacheHoy.ms > 1000) cacheHoy = { ms: ahora, iso: formatoColombia.format(ahora) };
  return cacheHoy.iso;
}
