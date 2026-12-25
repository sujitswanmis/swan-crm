'use client';
import React,{startTransition,useEffect,useMemo,useRef,useState} from 'react';
import {useTableColumnResize,ColumnResizer} from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import {Notice} from './MappingEditor';

export function integrationPageSize(value) {
  if(!['number','string'].includes(typeof value))return 25;
  if(value==='All'||Number(value)===100000)return 100000;
  const size=Number(value);
  return Number.isSafeInteger(size)&&size>=1&&size<=1000?size:25;
}
export default function IntegrationTable({columns,resource,type,loadRows,refreshKey,scopeKey,statuses=[],dateFilters=false}) {
  const [query,setQuery]=useState(()=>{
    let initialSize = 25;
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize!==undefined) initialSize = integrationPageSize(s.defaultPageSize);
      } catch { /* Keep the safe default if cached settings cannot be read. */ }
    }
    return {currentPage:1,pageSize:initialSize,search:'',status:'',fromDate:'',toDate:''};
  });
  const [search,setSearch]=useState(''),[data,setData]=useState({rows:[],total:0,loading:true,error:''});
  const timer=useRef();
  const selection=useRef({scopeKey,resource,type});
  const widths=useMemo(()=>Object.fromEntries(columns.map(column=>[column.key,column.width || 180])),[columns]);
  const minimums=useMemo(()=>Object.fromEntries(columns.map(column=>[column.key,column.minWidth || 110])),[columns]);
  const resize=useTableColumnResize(`integrations:${scopeKey}:${resource}:${type || ''}`,widths,minimums);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(()=>{
    const previous=selection.current;
    selection.current={scopeKey,resource,type};
    if(previous.scopeKey!==scopeKey||previous.resource!==resource||previous.type!==type)startTransition(()=>setQuery(current=>({...current,currentPage:1})));
  },[scopeKey,resource,type]);
  useEffect(()=>{
    let active=true;
    // No polling. Pagination/filter requests run only while this page is mounted.
    Promise.resolve().then(()=>{if(active)setData(previous=>({...previous,loading:true,error:''}));return loadRows({resource,type,...query});}).then(result=>{
      if(!active)return;
      if(!result.success){setData({rows:[],total:0,loading:false,error:result.error});return;}
      const last=Math.max(1,Math.ceil(result.total/query.pageSize));
      if(query.currentPage>last){setQuery(previous=>({...previous,currentPage:last}));return;}
      setData({rows:result.rows,total:result.total,loading:false,error:''});
    }).catch(()=>{if(active)setData({rows:[],total:0,loading:false,error:'This integration list could not be loaded. Retry with Refresh.'});});
    return()=>{active=false;};
  },[query,resource,type,loadRows,refreshKey]);
  const update=patch=>setQuery(previous=>({...previous,...patch,currentPage:1}));
  const filterInputClass='crm-saas-input px-3 py-2 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm';
  return (
    <div className="mb-4">
      <div className="flex items-end gap-2.5 flex-wrap mb-3">
        <input
          aria-label="Search integration records"
          placeholder="Search records…"
          value={search}
          className={`${filterInputClass} w-full sm:w-[250px] max-w-full`}
          onChange={event=>{const value=event.target.value;setSearch(value);clearTimeout(timer.current);timer.current=setTimeout(()=>update({search:value}),300);}}
        />
        {statuses.length>0&&(
          <select
            aria-label="Filter status"
            value={query.status}
            className={`${filterInputClass} w-full sm:w-[170px] cursor-pointer`}
            onChange={event=>update({status:event.target.value})}
          >
            <option value="">All statuses</option>
            {statuses.map(status=><option key={status}>{status}</option>)}
          </select>
        )}
        {dateFilters&&(
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">
              From (IST)
              <input aria-label="From date IST" type="date" className={`${filterInputClass} tabular-nums`} value={query.fromDate} onChange={event=>update({fromDate:event.target.value})}/>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">
              To (IST)
              <input aria-label="To date IST" type="date" className={`${filterInputClass} tabular-nums`} value={query.toDate} onChange={event=>update({toDate:event.target.value})}/>
            </label>
          </>
        )}
      </div>
      {data.error&&<Notice tone="error">{data.error}</Notice>}
      <div className="overflow-auto max-h-[60dvh] border border-solid border-line rounded-2xl bg-surface" aria-busy={data.loading}>
        <table
          data-column-resize-managed="true"
          className="table-fixed border-separate border-spacing-0 w-full text-[0.83rem] text-ink"
          style={{minWidth:columns.reduce((total,c)=>total+(resize.colWidths[c.key] ?? widths[c.key]),0)}}
        >
          <thead className="z-10 bg-raised" style={{position:'sticky',top:0}}>
            <tr>
              {columns.map((column,index)=>(
                <th
                  key={column.key}
                  className="text-left px-3.5 py-3 text-xs font-semibold uppercase tracking-wider text-muted bg-raised border-0 border-b border-solid border-line"
                  style={{position:'sticky',top:0,zIndex:10,width:index===columns.length-1?undefined:(resize.colWidths[column.key] ?? widths[column.key]),minWidth:column.minWidth || 110}}
                >
                  {column.label}
                  {index<columns.length-1 && <ColumnResizer colKey={column.key} isResizing={resize.resizingCol===column.key} onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth}/>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.loading?(
              <tr><td colSpan={columns.length} className="p-8 text-muted">Loading records…</td></tr>
            ):data.error?(
              <tr><td colSpan={columns.length} className="p-8 text-muted">Records could not be loaded. Use Refresh to retry.</td></tr>
            ):data.rows.length?data.rows.map(row=>(
              <tr key={row.code} className="hover:bg-raised/60 transition-colors">
                {columns.map(column=>(
                  <td key={column.key} className="px-3.5 py-3 border-0 border-b border-solid border-line align-top break-words tabular-nums">
                    {column.render?column.render(row):String(row[column.key] ?? '—')}
                  </td>
                ))}
              </tr>
            )):(
              <tr><td colSpan={columns.length} className="p-12 text-center text-muted">No records in this scope.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <StandardTablePagination
        currentPage={query.currentPage}
        totalRecords={data.total}
        pageSize={query.pageSize}
        onPageChange={page => setQuery(prev => ({ ...prev, currentPage: page }))}
        onPageSizeChange={size => update({ pageSize: integrationPageSize(size) })}
      />
    </div>
  );
}

// Preserve absolute row indexes for edit, delete and selection handlers after paging.
function SettingsPage({ rows = [], filters = [], printable = false, children }) {
  const filterKey = JSON.stringify(filters);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const [size, setSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });
  const page = position.filterKey === filterKey
    ? Math.min(position.page, Math.max(1, Math.ceil(rows.length / size))) : 1;
  if (position.filterKey !== filterKey || position.page !== page) setPosition({ filterKey, page });
  const start = (page - 1) * size;
  const mapRows = render => printable ? rows.map(render) : rows.slice(start, start + size).map((row, index) => render(row, start + index));
  return (
    <div className="min-w-0 w-full">
      <div data-settings-viewport="">{children(mapRows)}</div>
      {rows.length > 0 && !printable && <StandardTablePagination
        currentPage={page} pageSize={size} totalRecords={rows.length}
        onPageChange={next => setPosition({ filterKey, page: next })}
        onPageSizeChange={next => { setSize(next); setPosition({ filterKey, page: 1 }); }}
      />}
    </div>
  );
}

export function SettingsGrid({ id, widths, children, ...pageProps }) {
  const keys = Object.keys(widths);
  const minimums = Object.fromEntries(keys.map(key => [key, Math.min(90, widths[key])]));
  const resize = useTableColumnResize('settings_' + id + '_widths_v1', widths, minimums);
  const width = key => resize.colWidths[key] ?? widths[key];
  const last = keys[keys.length - 1];
  const grid = {
    width,
    minWidth: keys.reduce((total, key) => total + width(key), 0),
    column: key => ({ width: key === last ? undefined : width(key), minWidth: minimums[key] }),
    handle: key => key === last ? null : (
      <ColumnResizer colKey={key} isResizing={resize.resizingCol === key}
        onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />
    )
  };
  return <SettingsPage {...pageProps}>{mapRows => children(grid, mapRows)}</SettingsPage>;
}
