// La 194, la 212 y la 213 exigen v_esco_produccion.kg_exportacion y kg_nacional. La 221 las sacó del catálogo
// (están vacías en producción), pero la vista las conserva: los montajes que corren esas migraciones las necesitan.
import catalogo from '../../utils/escoSql/catalogoConsulta.json';

export const CATALOGO_HISTORICO = {
  ...catalogo,
  views: catalogo.views.map((v) =>
    v.name === 'v_esco_produccion'
      ? { ...v, columns: [...v.columns, ...['kg_exportacion', 'kg_nacional'].map((name) => ({ name, type: 'numeric', sql_type: 'numeric' }))] }
      : v,
  ),
};
