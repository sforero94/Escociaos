import { BookOpen } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { GLOSARIO_UNIDADES, type OrigenTermino } from '@/utils/glosarioUnidades';

interface Props {
  abierto: boolean;
  onCerrar: () => void;
}

const ORIGEN: Record<OrigenTermino, { texto: string; clase: string }> = {
  prd: { texto: '§6 PRD', clase: 'bg-primary/10 text-primary-dark' },
  decidido: { texto: 'Decidido 1-dic', clase: 'bg-primary text-white' },
  recomendado: { texto: 'Recomendado', clase: 'bg-muted text-foreground' },
};

/**
 * Glosario de unidades (§6 del PRD). Un nombre por número dentro de cada
 * negocio; cada negocio conserva su vocabulario. Se abre desde la vista
 * Unidades y desde Producción → Rentabilidad.
 */
export function GlosarioUnidadesSheet({ abierto, onCerrar }: Props) {
  return (
    <Sheet open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader className="border-b border-gray-200 pr-12">
          <SheetTitle className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" />
            Glosario de unidades
          </SheetTitle>
          <SheetDescription>
            Un nombre por número dentro de cada negocio. Si un número no está aquí, primero se agrega con su
            fórmula y después se muestra.
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-6 space-y-6">
          {GLOSARIO_UNIDADES.map((grupo) => (
            <section key={grupo.titulo}>
              <h3 className="text-xs font-bold uppercase tracking-wide text-primary-dark mb-1">{grupo.titulo}</h3>
              <dl className="divide-y divide-gray-200">
                {grupo.terminos.map((t) => (
                  <div key={`${grupo.titulo}-${t.nombre}`} className="py-3">
                    <dt className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-foreground">{t.nombre}</span>
                      <span className={`text-[10px] font-semibold uppercase rounded px-1.5 py-0.5 ${ORIGEN[t.origen].clase}`}>
                        {ORIGEN[t.origen].texto}
                      </span>
                    </dt>
                    <dd className="text-sm text-foreground mt-1">{t.definicion}</dd>
                    <dd className="text-xs text-gray-500 mt-0.5">Dónde vive: {t.donde}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
