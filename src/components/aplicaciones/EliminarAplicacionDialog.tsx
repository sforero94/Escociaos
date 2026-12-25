import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { getSupabase } from '@/utils/supabase/client';
import {
  anticiparDevolucion, formatearCantidadConUnidad, type ProductoDevolucion,
} from '@/utils/devolucionInventarioAplicacion';

interface EliminarAplicacionDialogProps {
  aplicacionId: string;
  nombre: string;
  ocupado: boolean;
  /** Hay otra eliminación sin confirmar: se verifica primero, desde el aviso de la lista. */
  bloqueado: boolean;
  onClose: () => void;
  onConfirmar: () => void;
}

type Devolucion = ReturnType<typeof anticiparDevolucion>;

async function leerDevolucion(aplicacionId: string): Promise<Devolucion> {
  const supabase = getSupabase();
  const { data: movimientos, error } = await supabase
    .from('movimientos_inventario')
    .select('producto_id, cantidad, created_at, productos (nombre, unidad_medida)')
    .eq('aplicacion_id', aplicacionId)
    .eq('tipo_movimiento', 'Salida por Aplicación');
  if (error) throw error;

  const salidas = (movimientos ?? []).map((m) => ({
    producto_id: m.producto_id,
    nombre: m.productos?.nombre ?? 'Producto sin nombre',
    unidad: m.productos?.unidad_medida ?? '',
    cantidad: Number(m.cantidad),
    created_at: m.created_at ?? '',
  }));
  if (salidas.length === 0) return { vuelven: [], revisar: [] };

  const { data: ajustes, error: errorAjustes } = await supabase
    .from('movimientos_inventario')
    .select('producto_id, created_at')
    .eq('tipo_movimiento', 'Ajuste')
    .in('producto_id', [...new Set(salidas.map((s) => s.producto_id))]);
  if (errorAjustes) throw errorAjustes;

  return anticiparDevolucion(
    salidas,
    (ajustes ?? []).map((a) => ({ producto_id: a.producto_id, created_at: a.created_at ?? '' })),
  );
}

function ListaProductos({ titulo, nota, productos }: {
  titulo: string; nota?: string; productos: ProductoDevolucion[];
}) {
  if (productos.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-foreground">{titulo}</h3>
      {nota && <p className="text-sm text-muted-foreground">{nota}</p>}
      <ul className="divide-y divide-border rounded-lg border border-border">
        {productos.map((p) => (
          <li key={p.producto_id} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
            <span className="min-w-0 break-words">{p.nombre}</span>
            <span className="shrink-0 tabular-nums">{formatearCantidadConUnidad(p.cantidad, p.unidad)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EliminarAplicacionDialog({
  aplicacionId, nombre, ocupado, bloqueado, onClose, onConfirmar,
}: EliminarAplicacionDialogProps) {
  const [devolucion, setDevolucion] = useState<Devolucion | null>(null);
  const [errorLectura, setErrorLectura] = useState(false);

  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vigente = true;
    leerDevolucion(aplicacionId)
      .then((d) => { if (vigente) setDevolucion(d); })
      .catch((error: unknown) => {
        console.warn('No se pudo leer el inventario de la aplicación:', error);
        if (vigente) setErrorLectura(true);
      });
    return () => { vigente = false; };
  }, [aplicacionId, intento]);

  const reintentarLectura = () => {
    setErrorLectura(false);
    setIntento((n) => n + 1);
  };

  const sinSalidas = devolucion && devolucion.vuelven.length === 0 && devolucion.revisar.length === 0;

  return (
    <Dialog open onOpenChange={(abierto) => { if (!abierto && !ocupado) onClose(); }}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Eliminar aplicación</DialogTitle>
          <DialogDescription>
            Vas a eliminar «{nombre}» con sus mezclas, cálculos y lotes. Esta acción no se puede deshacer.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {!devolucion && !errorLectura && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Revisando qué vuelve al inventario…
            </p>
          )}
          {errorLectura && (
            <div role="alert" className="space-y-2 text-sm">
              <p>No se pudo revisar qué vuelve al inventario. Intenta de nuevo antes de eliminar.</p>
              <Button type="button" variant="outline" onClick={reintentarLectura}>Reintentar</Button>
            </div>
          )}
          {sinSalidas && (
            <p className="text-sm">Esta aplicación no descontó productos. El inventario no cambia.</p>
          )}
          {devolucion && (
            <>
              <ListaProductos titulo="Vuelve al inventario" productos={devolucion.vuelven} />
              <ListaProductos
                titulo="Revisa a mano"
                nota="Estos productos tuvieron un ajuste de inventario después de la aplicación. Su saldo no cambia."
                productos={devolucion.revisar}
              />
            </>
          )}
          {bloqueado && (
            <p role="alert" className="text-sm">
              Hay una eliminación sin confirmar. Cierra esta ventana y verifícala primero.
            </p>
          )}
        </DialogBody>

        <DialogFooter className="gap-3">
          <Button type="button" variant="outline" disabled={ocupado} onClick={onClose}>Cancelar</Button>
          <Button
            type="button"
            variant="destructive"
            disabled={ocupado || bloqueado || !devolucion}
            onClick={onConfirmar}
          >
            {ocupado && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Eliminar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
