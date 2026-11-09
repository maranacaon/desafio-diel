import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { InfoNotice } from '../../../components/ui/info-notice';
import type { EnvironmentSeries } from '../environment-api';
import { chartData } from '../chart-data';

interface ChartProps {
  series: EnvironmentSeries;
  min: number;
  max: number;
  timeZone: string;
}

export function TemperatureChart({ series, min, max, timeZone }: ChartProps) {
  const data = chartData(series.dados, series.intervalo_minutos);
  const externalData = series.temperatura_externa.map((point) => ({
    time: Date.parse(point.timestamp),
    temperature: point.temperature,
  }));
  const times = [...data.map((point) => point.time), ...externalData.map((point) => point.time)];
  const axisDate = new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fullDate = new Intl.DateTimeFormat('pt-BR', { timeZone, dateStyle: 'short', timeStyle: 'short' });
  const start = Math.min(Date.parse(series.periodo.inicio), ...times);
  const end = Math.max(Date.parse(series.periodo.fim), ...times);

  if (!data.length && !externalData.length) {
    return <p className="py-12 text-center text-sm text-muted">Não há leituras para este período.</p>;
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink">
        {series.dados.length > 0 && (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-white bg-brand-700 ring-1 ring-brand-700" />
            Temperatura média
          </span>
        )}

        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-5 border-t-2 border-dashed border-orange-600" />
          Temperatura externa
        </span>

        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-5 rounded-sm border border-cyan-600 bg-cyan-100" />
          Faixa de conforto
        </span>

        <span className="text-xs text-muted">
          {series.dados.length > 0
            ? `${series.dados.length} ${series.dados.length === 1 ? 'intervalo com leituras' : 'intervalos com leituras'}`
            : 'Não há leituras internas neste período.'}
        </span>
      </div>

      <div className="h-80 w-full rounded-lg bg-slate-50/60 pt-3" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />

            <XAxis type="number" dataKey="time" domain={[start, end]} tickFormatter={(value: number) => axisDate.format(value)}
              tick={{ fontSize: 12, fill: '#475569' }} minTickGap={40} />

            <YAxis domain={['auto', 'auto']} tick={{ fontSize: 12, fill: '#475569' }} unit=" °C" width={65} />

            <Tooltip labelFormatter={(value) => fullDate.format(Number(value))}
              formatter={(value, name) => [
                `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C`,
                name === 'Temperatura externa' ? 'Temperatura externa' : 'Temperatura média',
              ]} />

            <ReferenceArea y1={min} y2={max} fill="#42b6cd" fillOpacity={0.18} ifOverflow="extendDomain" />

            <Line type="linear" dataKey="average" stroke="#3730a3" strokeWidth={3}
              dot={{ r: 5, fill: '#3730a3', stroke: '#ffffff', strokeWidth: 1.5 }}
              activeDot={{ r: 7, fill: '#3730a3', stroke: '#ffffff', strokeWidth: 2 }}
              connectNulls={false} isAnimationActive={false} />

            {externalData.length > 0 && (
              <Line data={externalData} type="linear" dataKey="temperature" name="Temperatura externa"
                stroke="#c2410c" strokeWidth={2} strokeDasharray="6 4"
                dot={externalData.length === 1 ? { r: 4, fill: '#c2410c', stroke: '#ffffff', strokeWidth: 1.5 } : false}
                activeDot={{ r: 5, fill: '#c2410c', stroke: '#ffffff', strokeWidth: 1.5 }}
                connectNulls={false} isAnimationActive={false} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <InfoNotice className="mt-3">
        {series.dados.length > 0 && `A temperatura interna mostra a média das leituras em intervalos de ${series.intervalo_minutos} minutos. `}
        {series.temperatura_externa.length > 0
          ? 'A temperatura externa é horária e fornecida pela Open-Meteo. '
          : 'Temperatura externa indisponível para este local e período. '}
        Passe o cursor sobre o gráfico para ver os valores. Lacunas indicam intervalos sem leituras;
        os horários estão no fuso {timeZone}.
      </InfoNotice>

      <details className="mt-4 text-sm text-brand-700">
        <summary className="cursor-pointer font-medium">Ver leituras em tabela</summary>

        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left text-xs text-ink">
            <caption className="sr-only">Temperaturas agregadas por intervalo</caption>

            <thead>
              <tr>
                <th scope="col" className="p-2">Início do intervalo</th>

                <th scope="col" className="p-2">Média</th>

                <th scope="col" className="p-2">Mínima</th>

                <th scope="col" className="p-2">Máxima</th>

                <th scope="col" className="p-2">Amostras</th>
              </tr>
            </thead>

            <tbody>{series.dados.map((point) => (
              <tr key={point.timestamp} className="border-t border-slate-100">
                <td className="p-2">{fullDate.format(new Date(point.timestamp))}</td>

                <td className="p-2">{point.average.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C</td>

                <td className="p-2">{point.minimum.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C</td>

                <td className="p-2">{point.maximum.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C</td>

                <td className="p-2">{point.samples}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}
