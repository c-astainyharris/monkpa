const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';
export async function getListings(params:Record<string,string>={}) { const q=new URLSearchParams(params); const r=await fetch(`${API}/listings?${q}`); if(!r.ok) throw new Error('Could not load listings'); return r.json(); }
export async function getListing(id:string) { const r=await fetch(`${API}/listings/${id}`); if(!r.ok) throw new Error('Listing not found'); return r.json(); }
