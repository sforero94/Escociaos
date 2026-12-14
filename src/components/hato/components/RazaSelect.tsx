// ARCHIVO: components/hato/components/RazaSelect.tsx
// DESCRIPCIÓN: Desplegable "Raza" compartido por la ficha (EditarAnimalDialog)
// y el alta (CrearAnimalDialog). Las opciones vienen de `hato_config.razas`
// (Configuración → Hato); la lógica vive en `utils/hato/razasHato.ts`.
//
// `value` es el valor del Select (clave en minúsculas o `SIN_RAZA`), no la
// raza guardada: el caller traduce con `valorSelectRaza` al abrir y con
// `razaDesdeValorSelect` al guardar.

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRazasHato } from '../hooks/useRazasHato';
import { SIN_RAZA, opcionesRaza } from '@/utils/hato/razasHato';

export function RazaSelect({
  id,
  value,
  onChange,
  activo,
  razaGuardada,
}: {
  id: string;
  value: string;
  onChange: (valor: string) => void;
  /** Carga la configuración solo mientras el diálogo está abierto. */
  activo: boolean;
  /** Raza que el animal ya tiene en la base (para conservarla si salió de la
   * configuración). En un alta va vacía. */
  razaGuardada?: string | null;
}) {
  const { razas, loading, error } = useRazasHato(activo);
  const opciones = opcionesRaza(razas, razaGuardada);

  return (
    <>
      <Select value={value} onValueChange={onChange} disabled={loading}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={loading ? 'Cargando razas…' : 'Selecciona'} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SIN_RAZA}>Sin raza</SelectItem>
          {opciones.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p className="text-xs text-red-600">No se pudieron cargar las razas de la configuración: {error}</p>
      )}
      {!loading && !error && razas.length === 0 && (
        <p className="text-xs text-gray-500">No hay razas en Configuración → Hato.</p>
      )}
    </>
  );
}
