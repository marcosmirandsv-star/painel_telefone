import {notFound} from 'next/navigation'
import FixturePortal from './FixturePortal'
export const dynamic='force-dynamic'
export default function HomologacaoPage(){
 if(process.env.VERCEL_ENV!=='preview')notFound()
 return <FixturePortal/>
}
