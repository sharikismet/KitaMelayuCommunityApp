import {OsmMosqueMap} from './OsmMosqueMap'
import type {Position,VenueDetails} from '@/lib/osmMosques'
export function InAppMosqueMap(props:{district?:string;initial?:Position|null;chooseLocation?:boolean;venueOnly?:boolean;selectMosque?:boolean;compact?:boolean;onPick?:(p:Position,details?:VenueDetails)=>void}){
  return <OsmMosqueMap {...props}/>
}
