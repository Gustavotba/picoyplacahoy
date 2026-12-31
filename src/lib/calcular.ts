import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { esFestivo } from './festivos';
import { ciudadEnFecha } from './versiones';
import type { Ciudad, TipoVehiculo, DiaSemana, ResultadoPicoPlaca, CriterioPlaca } from './tipos';
import { esPlaceholder, esSemanalPorDia, esQuincenalPorFecha, esParImparPorFecha } from './tipos';

/** Mapa de número de día (0=dom) a DiaSemana */
const DIAS_SEMANA: DiaSemana[] = [
  'domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado',
];

/** Nombres legibles de los días */
export const DIAS_LEGIBLES: Record<string, string> = {
  lunes: 'Lunes',
  martes: 'Martes',
  miercoles: 'Miércoles',
  jueves: 'Jueves',
  viernes: 'Viernes',
  sabado: 'Sábado',
  domingo: 'Domingo',
};

/** Nombres legibles para criterio de placa */
export const CRITERIO_LEGIBLE: Record<string, string> = {
  ultimo_digito: 'último dígito',
  primer_digito: 'primer dígito',
};

/**
 * Obtiene la fecha actual en zona horaria de Colombia.
 * Útil porque el servidor puede estar en otra zona horaria.
 */
export function fechaColombia(): Date {
  const ahora = new Date();
  const opciones = ahora.toLocaleString('en-US', { timeZone: 'America/Bogota' });
  return new Date(opciones);
}

/** Formatea una fecha al estilo colombiano: "lunes 12 de abril de 2026" */
export function formatearFechaColombia(fecha: Date): string {
  return format(fecha, "EEEE d 'de' MMMM 'de' yyyy", { locale: es });
}

/**
 * Pone en mayúscula únicamente la primera letra.
 *
 * Hace falta porque `date-fns` en español devuelve "martes 4 de agosto de 2026"
 * y la clase `capitalize` de Tailwind escribiría "Martes 4 De Agosto De 2026".
 * Sí sirve `capitalize` para palabras sueltas como "lun" o "ago".
 */
export function conMayusculaInicial(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Pasa una fecha guardada como "2026-11-16" a palabras: "16 de noviembre de 2026".
 * Con `corta` da "lun 16 nov", para tablas apretadas. Va a MEDIODÍA para que
 * ninguna zona horaria la corra un día.
 */
export function fechaLegible(iso: string, corta = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const fecha = new Date(iso + 'T12:00:00');
  return format(fecha, corta ? 'EEE d MMM' : "d 'de' MMMM 'de' yyyy", { locale: es });
}

/**
 * ¿Se acepta este ?fecha=? Solo AAAA-MM-DD válido y entre 7 días antes y 31
 * días después de hoy. Fuera de ese rango la página manda a la versión sin
 * fecha: deja el espacio de direcciones finito para los robots.
 */
export function fechaPermitida(fecha: string | null, hoy: Date): fecha is string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const f = new Date(fecha + 'T12:00:00');
  if (Number.isNaN(f.getTime()) || formatearISO(f) !== fecha) return false;
  const base = new Date(formatearISO(hoy) + 'T12:00:00');
  const dias = Math.round((f.getTime() - base.getTime()) / 86_400_000);
  return dias >= -7 && dias <= 31;
}

/** Formatea una fecha como ISO: "2026-04-12" */
export function formatearISO(fecha: Date): string {
  return format(fecha, 'yyyy-MM-dd');
}

/**
 * Texto de la placa para el recuadro amarillo grande. Con 2 dígitos cabe
 * "5 y 8"; con más (Bogotá restringe 5 a la vez) hay que compactar a "6·7·8·9·0",
 * y cuando están los 10 no se enumeran porque se desbordan del recuadro.
 */
export function placaDestacada(placas: number[]): string {
  if (placas.length >= 10) return 'TODAS';
  return placas.length <= 2 ? placas.join(' y ') : placas.join('·');
}

/** Arma la lista de dígitos para el mensaje: "8", "5 y 8", "6, 7, 8, 9 y 0" */
function listarPlacas(placas: number[]): string {
  if (placas.length === 1) return String(placas[0]);
  return `${placas.slice(0, -1).join(', ')} y ${placas[placas.length - 1]}`;
}

/**
 * Frase completa para el mensaje. Cuando la restricción cubre los 10 dígitos
 * (ej. la carga de más de 20 años en Bogotá, restringida en horas pico) no tiene
 * sentido enumerarlos: se dice "todas las placas".
 */
function describirPlacas(criterio: CriterioPlaca, placas: number[]): string {
  if (placas.length >= 10) return 'todas las placas';
  return `placas con ${CRITERIO_LEGIBLE[criterio]} ${listarPlacas(placas)}`;
}

/** Verifica si una fecha está dentro del rango de vigencia de la ciudad */
function dentroDeVigencia(ciudad: Ciudad, fecha: Date): boolean {
  if (!ciudad.vigencia_desde || !ciudad.vigencia_hasta) return true;
  const fechaISO = formatearISO(fecha);
  return fechaISO >= ciudad.vigencia_desde && fechaISO <= ciudad.vigencia_hasta;
}

/** Verifica si una fecha es fin de semana */
function esFinDeSemana(fecha: Date): boolean {
  const dia = fecha.getDay();
  return dia === 0 || dia === 6;
}

/**
 * Motor principal: calcula si aplica pico y placa para un tipo de vehículo
 * en una ciudad y fecha dada.
 */
export function calcularPicoPlaca(
  ciudadDada: Ciudad,
  tipo: TipoVehiculo,
  fecha: Date,
): ResultadoPicoPlaca {
  // La regla que rige ESE día (puede ser la nueva si trae cambio programado)
  const ciudad = ciudadEnFecha(ciudadDada, formatearISO(fecha));
  const vehiculo = ciudad.vehiculos[tipo];

  // Vehículo sin restricción (formato nuevo, aplica: false sin restricciones)
  if (!vehiculo.aplica && !('restricciones' in vehiculo)) {
    const desc = 'descripcion' in vehiculo ? vehiculo.descripcion : '';
    return {
      aplica: false,
      esFestivo: false,
      esDiaHabil: false,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: [],
      horarioTexto: '',
      descripcionVehiculo: desc,
      mensaje: desc || `No hay Pico y Placa para este tipo de vehículo en ${ciudad.nombre}.`,
    };
  }

  // Formato placeholder (ciudades sin datos verificados)
  if (esPlaceholder(vehiculo)) {
    const tieneDatos = Object.values(vehiculo.restricciones).some(
      (placas) => placas && placas.some((p) => p !== 'pendiente_verificar'),
    );
    if (!tieneDatos) {
      // Aunque no tengamos los dígitos, SÍ sabemos que en festivo (o en un día
      // fuera de los días hábiles del decreto) la medida no rige. Antes la
      // página mostraba "?" un festivo, cuando la respuesta honesta es "libre".
      const festivoSinDatos = esFestivo(fecha);
      const diaSinDatos = DIAS_SEMANA[fecha.getDay()];
      const diasHabiles = vehiculo.dias_habiles ?? [];
      // Los JSON viejos guardan los días abreviados ("lun", "mie"); se aceptan
      // también completos. Las 3 primeras letras de DIAS_SEMANA coinciden.
      const fueraDeDias =
        diasHabiles.length > 0 &&
        !diasHabiles.includes(diaSinDatos) &&
        !diasHabiles.includes(diaSinDatos.slice(0, 3));
      if ((festivoSinDatos && !vehiculo.aplica_festivos) || fueraDeDias) {
        return {
          aplica: false,
          esFestivo: festivoSinDatos,
          esDiaHabil: false,
          esPendiente: false,
          datosDesactualizados: false,
          placasRestringidas: [],
          horarioTexto: vehiculo.horario,
          mensaje: festivoSinDatos
            ? 'Hoy es festivo. No aplica Pico y Placa.'
            : 'Hoy no aplica Pico y Placa.',
        };
      }
      return {
        aplica: false,
        esFestivo: esFestivo(fecha),
        esDiaHabil: true,
        esPendiente: true,
        datosDesactualizados: false,
        placasRestringidas: [],
        horarioTexto: vehiculo.horario,
        mensaje: 'Datos pendientes de verificación. Consulta la fuente oficial.',
      };
    }
    // Si hay datos reales en formato viejo, procesar normalmente
    const festivo = esFestivo(fecha);
    const diaSemana = DIAS_SEMANA[fecha.getDay()];
    if (festivo && !vehiculo.aplica_festivos) {
      return {
        aplica: false, esFestivo: true, esDiaHabil: true,
        esPendiente: false, datosDesactualizados: false,
        placasRestringidas: [], horarioTexto: vehiculo.horario,
        mensaje: 'Hoy es festivo. No aplica Pico y Placa.',
      };
    }
    const placas = vehiculo.restricciones[diaSemana] ?? [];
    return {
      aplica: placas.length > 0,
      esFestivo: festivo, esDiaHabil: true,
      esPendiente: false, datosDesactualizados: false,
      placasRestringidas: placas.filter((p) => p !== 'pendiente_verificar').map(Number),
      horarioTexto: vehiculo.horario,
      mensaje: placas.length > 0
        ? `Hoy aplica Pico y Placa para placas: ${placas.join(', ')}.`
        : 'Hoy no aplica Pico y Placa.',
    };
  }

  // --- Formato nuevo (con modalidad) ---

  const festivo = esFestivo(fecha);
  const finDeSemana = esFinDeSemana(fecha);
  const diaSemana = DIAS_SEMANA[fecha.getDay()];

  // Campos comunes de vehículos con restricción activa
  const vehiculoActivo = vehiculo as { aplica_festivos: boolean; aplica_fines_de_semana: boolean; horario_texto: string; criterio_placa?: string; descripcion?: string };

  // Los festivos y fines de semana se resuelven ANTES de mirar la vigencia:
  // en esos días nunca hay restricción, así que la respuesta sigue siendo
  // correcta aunque el decreto cargado ya haya vencido o todavía no empiece
  // a regir (por ejemplo, el fin de semana que separa dos semestres).

  // Si es festivo y no aplica en festivos
  if (festivo && !vehiculoActivo.aplica_festivos) {
    return {
      aplica: false,
      esFestivo: true,
      esDiaHabil: false,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: [],
      horarioTexto: vehiculoActivo.horario_texto,
      criterioPlaca: vehiculoActivo.criterio_placa as ResultadoPicoPlaca['criterioPlaca'],
      descripcionVehiculo: vehiculoActivo.descripcion,
      mensaje: 'Hoy es festivo. No aplica Pico y Placa.',
    };
  }

  // Sábados con calendario propio (Bucaramanga): la tabla de lunes a viernes no
  // dice nada del sábado, pero el decreto trae qué dígitos tocan cada sábado.
  const sabadosPorFecha =
    esSemanalPorDia(vehiculo) && fecha.getDay() === 6 ? vehiculo.sabados_por_fecha : undefined;

  // Si es fin de semana y no aplica en fines de semana
  if (finDeSemana && !vehiculoActivo.aplica_fines_de_semana && !sabadosPorFecha) {
    return {
      aplica: false,
      esFestivo: festivo,
      esDiaHabil: false,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: [],
      horarioTexto: vehiculoActivo.horario_texto,
      criterioPlaca: vehiculoActivo.criterio_placa as ResultadoPicoPlaca['criterioPlaca'],
      descripcionVehiculo: vehiculoActivo.descripcion,
      mensaje: 'Hoy es fin de semana. No aplica Pico y Placa.',
    };
  }

  // Suspensión temporal decretada: la medida existe pero no se está aplicando
  // (ej. Quibdó tras el sismo del 10 de agosto de 2026). Se explica el motivo
  // para que la página no diga "no aplica" a secas.
  if (ciudad.suspension_temporal) {
    const s = ciudad.suspension_temporal;
    const fechaISO = formatearISO(fecha);
    if (fechaISO >= s.desde && fechaISO <= s.hasta && (!s.tipos || s.tipos.includes(tipo))) {
      return {
        aplica: false,
        esFestivo: festivo,
        esDiaHabil: true,
        esPendiente: false,
        datosDesactualizados: false,
        esSuspendido: true,
        placasRestringidas: [],
        horarioTexto: vehiculoActivo.horario_texto,
        criterioPlaca: vehiculoActivo.criterio_placa as ResultadoPicoPlaca['criterioPlaca'],
        descripcionVehiculo: vehiculoActivo.descripcion,
        // La fecha va en palabras ("domingo 10 de enero de 2027"), no en ISO.
        mensaje: `El Pico y Placa está suspendido temporalmente por ${s.motivo} (${s.decreto}). Hoy puedes circular; la medida se retoma al terminar el ${formatearFechaColombia(new Date(s.hasta + 'T12:00:00'))}.`,
      };
    }
  }

  // Periodo por confirmar: sabemos que algo cambia esos días, pero todavía no
  // hay acto oficial que diga qué (ej. la pausa de fin de año de Bogotá).
  if (ciudad.periodo_por_confirmar) {
    const p = ciudad.periodo_por_confirmar;
    const fechaISO = formatearISO(fecha);
    if (fechaISO >= p.desde && fechaISO <= p.hasta && (!p.tipos || p.tipos.includes(tipo))) {
      return {
        aplica: false,
        esFestivo: festivo,
        esDiaHabil: true,
        esPendiente: false,
        datosDesactualizados: true,
        placasRestringidas: [],
        horarioTexto: vehiculoActivo.horario_texto,
        criterioPlaca: vehiculoActivo.criterio_placa as ResultadoPicoPlaca['criterioPlaca'],
        descripcionVehiculo: vehiculoActivo.descripcion,
        mensaje: p.motivo,
      };
    }
  }

  // Verificar vigencia (solo para días hábiles, donde sí importa qué decreto rige)
  if (!dentroDeVigencia(ciudad, fecha)) {
    return {
      aplica: false,
      esFestivo: false,
      esDiaHabil: false,
      esPendiente: false,
      datosDesactualizados: true,
      placasRestringidas: [],
      horarioTexto: '',
      mensaje: 'Los datos de restricción están fuera del periodo de vigencia. Verifica con la fuente oficial.',
    };
  }

  // Sábado con calendario por fecha (solo llega aquí si el vehículo lo trae)
  if (esSemanalPorDia(vehiculo) && sabadosPorFecha) {
    const fechaISO = formatearISO(fecha);
    const placasSabado = sabadosPorFecha[fechaISO];
    const ultimoSabado = Object.keys(sabadosPorFecha).sort().at(-1);
    const horario = vehiculo.horario_sabado;
    // Mismo seguro que los calendarios por fecha: pasado el último sábado
    // cargado no sabemos qué toca, y "libre" sería un invento.
    if (!placasSabado && ultimoSabado && fechaISO > ultimoSabado) {
      return {
        aplica: false,
        esFestivo: festivo,
        esDiaHabil: true,
        esPendiente: false,
        datosDesactualizados: true,
        placasRestringidas: [],
        horarioTexto: horario?.texto ?? vehiculo.horario_texto,
        criterioPlaca: vehiculo.criterio_placa,
        descripcionVehiculo: vehiculo.descripcion,
        mensaje: 'Todavía no tenemos el calendario oficial de este sábado. Verifica con la fuente oficial.',
      };
    }
    const placas = placasSabado ?? [];
    return {
      aplica: placas.length > 0,
      esFestivo: festivo,
      esDiaHabil: true,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: placas,
      horarioTexto: horario?.texto ?? vehiculo.horario_texto,
      horarioInicio: horario?.inicio ?? vehiculo.horario_inicio,
      horarioFin: horario?.fin ?? vehiculo.horario_fin,
      criterioPlaca: vehiculo.criterio_placa,
      descripcionVehiculo: vehiculo.descripcion,
      mensaje: placas.length > 0
        ? `Hoy sábado aplica Pico y Placa para ${describirPlacas(vehiculo.criterio_placa, placas)}.`
        : 'Hoy no aplica Pico y Placa para este tipo de vehículo.',
    };
  }

  // Modalidad semanal por día
  if (esSemanalPorDia(vehiculo)) {
    const placas = vehiculo.rotacion[diaSemana] ?? [];
    return {
      aplica: placas.length > 0,
      esFestivo: festivo,
      esDiaHabil: true,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: placas,
      horarioTexto: vehiculo.horario_texto,
      horarioInicio: vehiculo.horario_inicio,
      horarioFin: vehiculo.horario_fin,
      criterioPlaca: vehiculo.criterio_placa,
      descripcionVehiculo: vehiculo.descripcion,
      mensaje: placas.length > 0
        ? `Hoy aplica Pico y Placa para ${describirPlacas(vehiculo.criterio_placa, placas)}.`
        : 'Hoy no aplica Pico y Placa para este tipo de vehículo.',
    };
  }

  // Modalidad quincenal por fecha
  if (esQuincenalPorFecha(vehiculo)) {
    const fechaISO = formatearISO(fecha);
    // Seguro contra el calendario agotado (LECCIONES.md): si la fecha cae
    // DESPUÉS de la última cargada, no sabemos qué toca. Antes la página decía
    // "libre" con toda confianza (taxis de Bogotá, octubre y noviembre de 2026).
    const ultimaCargada = Object.values(vehiculo.fechas_restriccion).flat().sort().at(-1);
    // Solo en días en que la medida opera (un domingo de los taxis de Bogotá
    // sigue siendo libre aunque el calendario se haya acabado).
    const diaOpera = !vehiculo.dias_aplicables?.length || vehiculo.dias_aplicables.includes(diaSemana);
    if (vehiculo.aplica && diaOpera && ultimaCargada && fechaISO > ultimaCargada) {
      return {
        aplica: false,
        esFestivo: festivo,
        esDiaHabil: true,
        esPendiente: false,
        datosDesactualizados: true,
        placasRestringidas: [],
        horarioTexto: vehiculo.horario_texto,
        criterioPlaca: vehiculo.criterio_placa,
        descripcionVehiculo: vehiculo.descripcion,
        mensaje: 'Todavía no tenemos el calendario oficial de esta fecha. Verifica con la fuente oficial.',
      };
    }
    const placasHoy: number[] = [];
    for (const [digito, fechas] of Object.entries(vehiculo.fechas_restriccion)) {
      if (fechas.includes(fechaISO)) {
        placasHoy.push(Number(digito));
      }
    }
    placasHoy.sort((a, b) => a - b);
    return {
      aplica: placasHoy.length > 0,
      esFestivo: festivo,
      esDiaHabil: true,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: placasHoy,
      horarioTexto: vehiculo.horario_texto,
      horarioInicio: vehiculo.horario_inicio,
      horarioFin: vehiculo.horario_fin,
      criterioPlaca: vehiculo.criterio_placa,
      descripcionVehiculo: vehiculo.descripcion,
      mensaje: placasHoy.length > 0
        ? `Hoy aplica Pico y Placa para ${describirPlacas(vehiculo.criterio_placa, placasHoy)}.`
        : 'Hoy no hay restricción de Pico y Placa para este tipo de vehículo.',
    };
  }

  // Modalidad par/impar según el día del mes (Bogotá, Turbaco)
  if (esParImparPorFecha(vehiculo)) {
    const esFechaPar = fecha.getDate() % 2 === 0;
    const placas = esFechaPar
      ? vehiculo.regla_par_impar.fecha_par
      : vehiculo.regla_par_impar.fecha_impar;
    return {
      aplica: placas.length > 0,
      esFestivo: festivo,
      esDiaHabil: true,
      esPendiente: false,
      datosDesactualizados: false,
      placasRestringidas: placas,
      horarioTexto: vehiculo.horario_texto,
      horarioInicio: vehiculo.horario_inicio,
      horarioFin: vehiculo.horario_fin,
      criterioPlaca: vehiculo.criterio_placa,
      descripcionVehiculo: vehiculo.descripcion,
      mensaje: placas.length > 0
        ? `Hoy es fecha ${esFechaPar ? 'par' : 'impar'}: aplica Pico y Placa para ${describirPlacas(vehiculo.criterio_placa, placas)}.`
        : 'Hoy no aplica Pico y Placa para este tipo de vehículo.',
    };
  }

  // Fallback (no debería llegar aquí)
  return {
    aplica: false,
    esFestivo: festivo,
    esDiaHabil: true,
    esPendiente: false,
    datosDesactualizados: false,
    placasRestringidas: [],
    horarioTexto: '',
    mensaje: 'No se pudo determinar el estado de Pico y Placa.',
  };
}

/**
 * Calcula el pico y placa para los próximos N días a partir de una fecha.
 * Útil para mostrar un calendario en la página de detalle.
 */
export interface DiaCalendario {
  fecha: Date;
  fechaTexto: string;
  diaCorto: string;
  numeroDia: number;
  mesCorto: string;
  esHoy: boolean;
  resultado: ResultadoPicoPlaca;
}

export function calcularProximosDias(
  ciudad: Ciudad,
  tipo: TipoVehiculo,
  fechaInicio: Date,
  dias: number = 7,
): DiaCalendario[] {
  const resultados: DiaCalendario[] = [];
  for (let i = 0; i < dias; i++) {
    const fecha = new Date(fechaInicio);
    fecha.setDate(fecha.getDate() + i);
    resultados.push({
      fecha,
      fechaTexto: format(fecha, "EEE d 'de' MMM", { locale: es }),
      diaCorto: format(fecha, 'EEE', { locale: es }).replace('.', ''),
      numeroDia: fecha.getDate(),
      mesCorto: format(fecha, 'MMM', { locale: es }).replace('.', ''),
      esHoy: i === 0,
      resultado: calcularPicoPlaca(ciudad, tipo, fecha),
    });
  }
  return resultados;
}
