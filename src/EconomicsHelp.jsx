import React,{useRef,useId} from 'react'
import {Info,X,Globe2,Landmark} from 'lucide-react'
import './economics-help.css'
const definitions={
'Nominal GDP':['Total value of goods and services produced in the country at current prices.','It measures the size of the economy, but can rise because prices rise.'],
'Real GDP':['Economic output adjusted for changes in prices.','It helps compare actual production across years.'],
'Real GDP Growth':['Percentage change in inflation-adjusted output.','Positive growth means more output; slower positive growth is not a contraction.'],
'Inflation':['The rate at which average consumer prices change.','Lower positive inflation means prices rise more slowly, not that prices fall.'],
'GDP per Capita':['GDP divided by population.','It measures average output per person, not average salary or household income.'],
'Agriculture':['Farming, fishing and related production.','Its share shows how much this sector contributes to GDP.'],
'Industry':['Production including manufacturing, construction and utilities.','Its share measures its contribution to GDP.'],
'Services':['Activities such as trade, transport, finance and other services.','Its share measures its contribution to GDP.'],
'Gross Capital Formation':['Investment in fixed assets and changes in inventories.','It helps describe investment activity, not stock market returns.'],
'Household Consumption (Real)':['Household spending adjusted for price changes.','It helps compare the volume of consumption over time.'],
'Household Consumption (Current)':['Household spending measured at current prices.','It can increase because households buy more or prices rise.'],
'Dataset':['A collection of related economic observations.','Choose the topic you want to explore.'],
'Table':['A specific indicator or breakdown within a dataset.','Check its units and price basis before comparing values.'],
'View':['Historical trend follows one series over time; period comparison compares available rows in one period.','Totals and components may overlap.'],
'Series':['A particular indicator, region or category tracked over time.','Choose what you want the chart to follow.'],
'Period':['The year or quarter represented by an observation.','Compare equivalent periods where possible.'],
'Regional Comparison':['Gross regional domestic product (GRDP) measures output produced within a region.','A larger economy does not necessarily mean higher income per resident.'],
'Sectoral Composition':['Shares of GDP attributed to economic sectors.','Shares describe composition, not sector growth rates.'],
'GDP at Current and Constant Prices':['Current prices include price changes; constant prices remove their effect.','Compare trends to distinguish monetary growth from changes in production.'],
'Household Consumption':['Spending on goods and services by households.','Real consumption helps distinguish changes in volume from changes in prices.'],
'Price changes':['Inflation measures changes in average consumer prices.','Individual households may experience different price changes.']}
definitions['GDP: Current vs. Constant Prices']=definitions['GDP at Current and Constant Prices'];definitions['Sector Value Added Shares']=definitions['Sectoral Composition'];definitions['Household spending']=definitions['Household Consumption'];
export function EconomicsInfo({term}){const ref=useRef(null),id=useId(),entry=definitions[term];if(!entry)return null;return <><button type="button" className="econ-info" aria-label={'Explain '+term} title={'Explain '+term} onClick={e=>{e.preventDefault();e.stopPropagation();ref.current.showModal()}}><Info size={15}/></button><dialog ref={ref} className="econ-dialog" aria-labelledby={id} onClick={e=>e.stopPropagation()}><div className="econ-dialog-head"><h3 id={id}>{term}</h3><button type="button" className="econ-info" aria-label="Close explanation" onClick={()=>ref.current.close()}><X size={20}/></button></div><h4>What does this mean?</h4><p>{entry[0]}</p><h4>Why does it matter?</h4><p>{entry[1]}</p></dialog></>}
export function DataSources({payload,loading,error}){const years=Object.values(payload?.series||{}).flat().map(x=>Number(x.year)).filter(Number.isFinite);return <div className="source-details"><h3>Data Sources</h3><p>{loading?'Loading national indicators':error?'National data unavailable':payload?.mode==='snapshot'?'National indicators: dataset snapshot':payload?'National indicators: API response':'National data not loaded'}</p>{years.length>0&&<p>National series coverage: {Math.min(...years)}–{Math.max(...years)} (varies by indicator).</p>}<h4><Globe2 size={17}/> World Bank</h4><p>National economic indicators and historical trends.</p><a href="https://data.worldbank.org/country/philippines" target="_blank" rel="noreferrer">Visit World Bank Data ↗</a><h4><Landmark size={17}/> Philippine Statistics Authority</h4><p>National accounts, regional economies and consumer price workbook snapshots. Coverage varies by table.</p><a href="https://openstat.psa.gov.ph/" target="_blank" rel="noreferrer">Visit PSA OpenSTAT ↗</a></div>}
