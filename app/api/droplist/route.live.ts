const closed = () => new Response(null, { status: 404 });
export { closed as GET, closed as POST, closed as DELETE, closed as OPTIONS, closed as HEAD, closed as PUT, closed as PATCH };
